// ME 571 palpation mapper: whole machine over Bluetooth (BLE), 2026-12-06, press + floor guard 12/7.
// Board: ESP32-S3-DevKitC-1, Arduino core esp32 3.2.0, Partition Scheme "Huge APP (3MB No OTA)".
// Pages (Chrome): ble_full/palp_bench.html (everything by hand), ble_full/palp_ring.html (speeds and
// one test ring), and the app (ui/app, "Device (Bluetooth)"). USB serial (115200, Newline) takes the
// same commands.
//
// Link: advertises as "PalpMapper" (Nordic UART Service). 10x a second it sends one status line:
//   S,<count>,<ms>,<rot deg x10>,<adv mm x100>,<flags>,<enc raw>,<magnet>,<load>,<servo us>,
//     <tip counts above the floor, x = unknown>,<servo dir learned: 1 / -1 / 0>,<adv mm/s x10>,<rot deg/s>,<servo offset us>,
//     <max extension counts>
//   flags: E drivers on, A advance homed, R rotation homed, a advance switch HIGH, r rotation slot HIGH
// It echoes "p,<x>" straight back for round-trip timing. Everything else it sends is a short reply.
//
// Servo floor (12/7): the rack is fully retracted at power-up, so the encoder reading at boot is the
// floor. The servo never drives back past it: back bursts, "g -x" and retracts stop FLOOR_MARGIN above
// it, and back is refused until one forward move has shown which way the encoder counts.
// Power up with the tip retracted. If the board resets with the tip out, the floor is wrong (too high,
// which is the safe side): push the tip in by hand with the servo limp (x), then reset.
// Ceiling (12/7): forward drive also stops at the max extension (km, saved in flash), so the rack can't be
// pushed out of the pinion. Set it on the bench: f bursts until the rack is near its end, then km <tip>.
//
// Nothing moves at power-up: drivers start OFF and nothing homes until you send h.
//   e / o      drivers on / off                 s        stop the current move
//   h          home advance, then rotation      ha / hr  home one axis
//   a 5        advance +5 mm (not homed: max 10 mm per command; homed: stays within 0..150 mm)
//   r 30       rotate +30 deg (max 90 per command, +/-370 deg net)
//   f / b      servo burst forward / back       g 10     servo until the encoder moved +10 deg
//   v 100      servo burst offset (us)          d 120    servo burst length (ms)
//   n 1500     servo neutral (us)               c        hold neutral      x   servo limp
//   t          tare load cell                   i        I2C scan          p   status on USB serial on/off
//   k F D      one press: push until |load| >= F counts or D encoder counts past contact, then retract
//              to where the push started. Streams P,<ms>,<travel counts>,<load> while pushing; ends with
//              K,<travel>,<contact travel or -1>,<peak |load|>,<why f/d/m/t/s>,<tip after>. Tare first (t).
//   kr         retract to the floor          kc 1500   contact threshold (load counts), saved on the board
//   ke [N]     extend the tip to N counts above the floor (default: the max), and hold there
//   km [N]     max extension, counts above the floor; saved on the board. Bare km reports it.
//   va 4       advance speed mm/s (0.5..6)   vr 30     rotation speed deg/s (3..45)   (homing speeds fixed)
//
// Pins (12/6 map): STEP 4/7, DIR 5/15, EN 6 (both drivers, active low), servo 16, rotation slot 18,
// advance limit switch 14 (NC to GND: LOW = clear, HIGH = pressed or broken wire),
// AS5600 SDA 8 / SCL 9, HX711 DOUT 12 / SCK 13.

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <Wire.h>
#include <Preferences.h>
#include "driver/gpio.h"

#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"
const char *BLE_NAME = "PalpMapper";
const uint32_t STATUS_PERIOD_MS = 100;

const int PIN_ADV_STEP = 4, PIN_ADV_DIR = 5, PIN_DRV_EN = 6, PIN_ROT_STEP = 7, PIN_ROT_DIR = 15;
const int PIN_SERVO = 16, PIN_ROT_HOME = 18, PIN_ADV_HOME = 14;  // 12/6: back on 14, the breakout's GPIO21 terminal is dead
const int PIN_SDA = 8, PIN_SCL = 9, PIN_HX_DOUT = 12, PIN_HX_SCK = 13;
const uint8_t AS5600_ADDR = 0x36;

// ---------------------------------------------------------------- mechanics (validated 12/5)
const bool ADV_INVERT = false, ROT_INVERT = false;  // 12/6: + = away from the limit switch
const int ADV_HOME_DIR = -1;   // limit switch at the retracted end: homing moves in -a
const int ROT_HOME_DIR = +1;   // homing approaches the slot moving in +r
const double ADV_STEPS_PER_MM = 400.0;            // 1/16 step, T8 8 mm lead
const double ROT_STEPS_PER_DEG = 12800.0 / 360.0;  // 1/16 step, 4:1 gear
const double ADV_SPEED = 2.0, ADV_HOME_FAST = 4.0, ADV_HOME_SLOW = 0.5;  // mm/s
const double ROT_SPEED = 15.0, ROT_HOME_SLOW = 3.0;                       // deg/s
const double ADV_JOG_MAX_UNHOMED = 10.0, ADV_TRAVEL_MM = 150.0, ADV_HOME_SEARCH_MM = 200.0;
const double ROT_JOG_MAX = 90.0, ROT_WIND_LIMIT = 370.0;
double advSpeed = ADV_SPEED, rotSpeed = ROT_SPEED;  // jog speeds, set with va / vr (12/7)

// ---------------------------------------------------------------- BLE link
BLEServer *server = nullptr;
BLECharacteristic *tx = nullptr;
volatile bool connected = false;
bool wasConnected = false, serialStatus = false;
volatile bool pongPending = false, cmdPending = false;
String pongText, cmdText;
uint32_t statusCount = 0, nextStatus = 0;

class ServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { connected = true; }
  void onDisconnect(BLEServer *) override { connected = false; }
};
class RxCb : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String v = c->getValue();
    v.trim();
    if (v.startsWith("p,")) { pongText = v + "\n"; pongPending = true; }
    else if (v.length()) { cmdText = v; cmdPending = true; }
  }
};

// Send a '\n'-terminated line, split to the negotiated packet size (the page rejoins on '\n').
void sendLine(const String &line) {
  if (!connected) return;
  uint16_t mtu = server->getPeerMTU(server->getConnId());
  unsigned chunk = (mtu > 23 ? mtu : 23) - 3;
  for (unsigned i = 0; i < line.length(); i += chunk) {
    unsigned end = i + chunk;
    if (end > line.length()) end = line.length();
    tx->setValue(line.substring(i, end));
    tx->notify();
  }
}
void reply(const String &s) { Serial.println(s); sendLine(s + "\n"); }

// ---------------------------------------------------------------- HX711 (bit-banged, channel A, gain 128)
long hxRaw = 0, hxOffset = 0;
bool hxOk = false, hxNew = false;
uint32_t hxLast = 0;
int tareLeft = 0, tareN = 0;
long long tareSum = 0;

void hxPoll() {  // non-blocking: reads only when a sample is ready (80 per second)
  if (digitalRead(PIN_HX_DOUT) == HIGH) { if (millis() - hxLast > 500) hxOk = false; return; }
  uint32_t v = 0;
  noInterrupts();
  for (int i = 0; i < 24; i++) {
    digitalWrite(PIN_HX_SCK, HIGH); delayMicroseconds(1);
    v = (v << 1) | (digitalRead(PIN_HX_DOUT) ? 1 : 0);
    digitalWrite(PIN_HX_SCK, LOW); delayMicroseconds(1);
  }
  digitalWrite(PIN_HX_SCK, HIGH); delayMicroseconds(1);  // 25th pulse: channel A, gain 128
  digitalWrite(PIN_HX_SCK, LOW);
  interrupts();
  if (v & 0x800000) v |= 0xFF000000;
  hxRaw = (long)(int32_t)v; hxOk = true; hxNew = true; hxLast = millis();
  if (tareLeft > 0) {
    tareSum += hxRaw; tareN++;
    if (--tareLeft == 0) { hxOffset = (long)(tareSum / tareN); reply("load tared"); }
  }
}
void startTare() { tareLeft = 10; tareN = 0; tareSum = 0; }

// ---------------------------------------------------------------- AS5600
int i2cRead(uint8_t reg, uint8_t *buf, int n) {
  Wire.beginTransmission(AS5600_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(AS5600_ADDR, (uint8_t)n) != n) return -1;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return n;
}
// raw 0..4095 (-1 = no answer); magnet: o ok, w weak, s strong, n none, - no answer
bool encRead(int &raw, char &mag) {
  uint8_t b[2], st;
  if (i2cRead(0x0C, b, 2) != 2) { raw = -1; mag = '-'; return false; }
  raw = ((b[0] & 0x0F) << 8) | b[1];
  if (i2cRead(0x0B, &st, 1) != 1) { mag = '?'; return true; }
  mag = !(st & 0x20) ? 'n' : (st & 0x10) ? 'w' : (st & 0x08) ? 's' : 'o';
  return true;
}
void i2cScan() {
  String s = "i2c:";
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { char h[6]; snprintf(h, sizeof h, " 0x%02X", a); s += h; }
  }
  reply(s == "i2c:" ? String("i2c: nothing found") : s);
}

// ---------------------------------------------------------------- servo (continuous rotation, LEDC 50 Hz)
const int SERVO_HZ = 50, SERVO_BITS = 14, SERVO_MIN_US = 600, SERVO_MAX_US = 2400;
int servoUs = 0, neutralUs = 1500, speedUs = 100, stepMs = 120;  // 100 us: 40 stays in the dead band going back

void servoWriteUs(int us) {
  if (us <= 0) { ledcWrite(PIN_SERVO, 0); servoUs = 0; return; }
  us = constrain(us, SERVO_MIN_US, SERVO_MAX_US);
  ledcWrite(PIN_SERVO, (uint32_t)((uint64_t)us * ((1UL << SERVO_BITS) - 1) * SERVO_HZ / 1000000UL));
  servoUs = us;
}

// ---------------------------------------------------------------- servo floor (12/7)
// encAcc unwraps the AS5600 from boot (0 = the floor). encSign is the sign of encAcc when the servo
// drives forward; it is learned on the first forward move of LEARN_COUNTS. Until then back is refused.
const long FLOOR_MARGIN = 40;         // counts (~3.5 deg of pinion, ~0.46 mm of rack) kept above the floor
const long LEARN_COUNTS = 40;
const long PRESS_MAX_TRAVEL = 1300;   // counts (~15 mm of rack): hard ceiling on one push
const long TIP_MAX_DEFAULT = 870;     // counts (~10 mm): max extension until km sets the measured one
long tipMax = TIP_MAX_DEFAULT;        // forward drive stops here (counts above the floor)
Preferences prefs;
const uint32_t PRESS_TIMEOUT_MS = 6000;
long encAcc = 0, contactCounts = 1500;
int encLast = -1, encSign = 0;
bool encHave = false, backTripped = false, quietGuard = false;
uint32_t encTried = 0;

long tipCounts() { return encSign ? encSign * encAcc : labs(encAcc); }  // counts above the floor
bool servoBack() { return servoUs > 0 && servoUs < neutralUs - 2; }
bool servoFwd() { return servoUs > neutralUs + 2; }

void encTrack() {
  encTried = millis();
  uint8_t b[2];
  if (i2cRead(0x0C, b, 2) != 2) {
    if (servoBack()) { servoWriteUs(neutralUs); backTripped = true; reply("err encoder lost: servo back stopped"); }
    return;
  }
  int now = ((b[0] & 0x0F) << 8) | b[1];
  if (!encHave) { encHave = true; encLast = now; encAcc = 0; return; }  // first good read is the floor
  int dd = now - encLast;
  if (dd > 2048) dd -= 4096;
  if (dd < -2048) dd += 4096;
  encAcc += dd; encLast = now;
  if (!encSign && servoFwd() && labs(encAcc) >= LEARN_COUNTS) {
    encSign = encAcc > 0 ? 1 : -1;
    reply(String("servo direction learned: encoder counts ") + (encSign > 0 ? "up" : "down") + " going forward");
  }
  if (servoFwd() && tipCounts() >= tipMax) {
    servoWriteUs(neutralUs); backTripped = true;
    if (!quietGuard) reply("servo stopped at the max extension (" + String(tipMax) + " counts)");
  }
  if (servoBack() && (!encSign || tipCounts() <= FLOOR_MARGIN)) {
    servoWriteUs(neutralUs); backTripped = true;
    if (!quietGuard) reply(encSign ? "servo back stopped at the start position" : "err servo back blocked: push forward once first");
  }
}

// Refuse a back move before it starts (the guard in encTrack also cuts it while it runs).
bool backAllowed() {
  if (!encHave) { reply("err encoder not answering: servo back blocked"); return false; }
  if (!encSign) { reply("err servo back blocked: push forward once first"); return false; }
  if (tipCounts() <= FLOOR_MARGIN) { reply("err at the start position: servo back blocked"); return false; }
  return true;
}

// ---------------------------------------------------------------- steppers (hardware timer ISR)
hw_timer_t *stepTimer = nullptr;
volatile long remaining = 0;
volatile int curStepPin = -1, curDir = 1;
volatile long *curPos = nullptr;
volatile bool stepHigh = false, moveDone = false, sensorHit = false;
volatile int stopPin = -1, stopLevel = 1, stopRun = 0;
volatile long advPos = 0, rotPos = 0;  // microsteps
bool drvOn = false, advHomed = false, rotHomed = false, aborted = false;

void ARDUINO_ISR_ATTR onStepTimer() {
  if (remaining <= 0) return;
  if (!stepHigh && stopPin >= 0) {  // before each pulse: stop once the sensor reads stopLevel 3 times running
    if (gpio_get_level((gpio_num_t)stopPin) == stopLevel) {
      if (++stopRun >= 3) { remaining = 0; sensorHit = true; moveDone = true; return; }
    } else stopRun = 0;
  }
  stepHigh = !stepHigh;
  gpio_set_level((gpio_num_t)curStepPin, stepHigh ? 1 : 0);
  if (!stepHigh) { *curPos += curDir; if (--remaining == 0) moveDone = true; }
}

void service();
bool takeStopRequest();

// Blocking move that keeps the link and sensors running. Returns the signed microsteps taken.
long runMove(bool adv, long n, double sps, int sPin = -1, int sLevel = HIGH) {
  aborted = false; sensorHit = false;
  if (n == 0) return 0;
  digitalWrite(adv ? PIN_ADV_DIR : PIN_ROT_DIR, ((n > 0) != (adv ? ADV_INVERT : ROT_INVERT)) ? HIGH : LOW);
  delayMicroseconds(5);
  volatile long *pos = adv ? &advPos : &rotPos;
  long start = *pos;
  curStepPin = adv ? PIN_ADV_STEP : PIN_ROT_STEP;
  curPos = pos; curDir = n > 0 ? 1 : -1;
  stopPin = sPin; stopLevel = sLevel; stopRun = 0;
  stepHigh = false; moveDone = false;
  remaining = labs(n);
  timerWrite(stepTimer, 0);
  timerAlarm(stepTimer, (uint64_t)(500000.0 / sps), true, 0);  // toggles at 2x the step rate
  timerStart(stepTimer);
  while (!moveDone) {
    service();
    if (takeStopRequest()) { noInterrupts(); remaining = 0; interrupts(); aborted = true; break; }
    delay(1);
  }
  timerStop(stepTimer);
  if (stepHigh) { *pos += curDir; stepHigh = false; }  // a pulse was mid-way: the driver already stepped
  gpio_set_level((gpio_num_t)curStepPin, 0);
  stopPin = -1; moveDone = false;
  return *pos - start;
}

double advMm() { return advPos / ADV_STEPS_PER_MM; }
double rotDeg() { return rotPos / ROT_STEPS_PER_DEG; }
String sgn(double v, int dec) { return (v >= 0 ? "+" : "") + String(v, dec); }

void drivers(bool on) {
  digitalWrite(PIN_DRV_EN, on ? LOW : HIGH);
  if (on && !drvOn) delay(5);
  drvOn = on;
  if (!on) { advHomed = false; rotHomed = false; }  // axes can be turned by hand while off
}

bool fail(const char *m) { reply(String("err ") + m); return false; }

bool homeAdv() {
  drivers(true);
  advHomed = false;
  const int d = ADV_HOME_DIR;
  const double spm = ADV_STEPS_PER_MM;
  reply("homing advance");
  // HIGH before homing means pressed OR an open circuit. Don't guess by moving: a far-from-home
  // carriage would be driven into the far end. If it really sits on the switch, jog off it first.
  if (digitalRead(PIN_ADV_HOME) == HIGH)
    return fail("adv switch reads PRESSED: if not on it, check wiring (NC tab, ground)");
  runMove(true, lround(d * ADV_HOME_SEARCH_MM * spm), ADV_HOME_FAST * spm, PIN_ADV_HOME, HIGH);
  if (aborted) return fail("advance homing stopped");
  if (!sensorHit) return fail("adv switch not reached in 200 mm");
  runMove(true, lround(-d * 2 * spm), ADV_HOME_FAST * spm);                   // back off
  runMove(true, lround(d * 4 * spm), ADV_HOME_SLOW * spm, PIN_ADV_HOME, HIGH);  // slow re-approach
  if (aborted || !sensorHit) return fail("advance slow pass failed");
  advPos = 0;
  runMove(true, lround(-d * 1 * spm), ADV_SPEED * spm);                       // park 1 mm off the switch
  advHomed = true;
  reply("advance homed, at " + sgn(advMm(), 2) + " mm");
  return true;
}

bool homeRot() {
  drivers(true);
  rotHomed = false;
  const int d = ROT_HOME_DIR;
  const double spd = ROT_STEPS_PER_DEG;
  reply("homing rotation");
  if (digitalRead(PIN_ROT_HOME) == HIGH) {  // vane already in the slot: back out first
    runMove(false, lround(-d * 30 * spd), ROT_SPEED * spd, PIN_ROT_HOME, LOW);
    if (aborted) return fail("rotation homing stopped");
    if (digitalRead(PIN_ROT_HOME) == HIGH) return fail("slot still HIGH 30 deg off: check sensor");
    runMove(false, lround(-d * 5 * spd), ROT_SPEED * spd);
  }
  runMove(false, lround(d * 370 * spd), ROT_SPEED * spd, PIN_ROT_HOME, HIGH);
  if (aborted) return fail("rotation homing stopped");
  if (!sensorHit) return fail("slot not found in 370 deg");
  runMove(false, lround(-d * 5 * spd), ROT_SPEED * spd);
  runMove(false, lround(d * 10 * spd), ROT_HOME_SLOW * spd, PIN_ROT_HOME, HIGH);
  if (aborted || !sensorHit) return fail("rotation slow pass failed");
  rotPos = 0;
  rotHomed = true;
  reply("rotation homed, at 0 deg");
  return true;
}

void jogAdv(double mm) {
  if (!drvOn) { reply("err drivers off: send e"); return; }
  if (advHomed) {
    double t = advMm() + mm;
    if (t < 0 || t > ADV_TRAVEL_MM) { reply("err would leave 0..150 mm (at " + sgn(advMm(), 2) + ")"); return; }
  } else if (fabs(mm) > ADV_JOG_MAX_UNHOMED) {
    mm = mm > 0 ? ADV_JOG_MAX_UNHOMED : -ADV_JOG_MAX_UNHOMED;
    reply("capped to 10 mm (not homed)");
  }
  bool towardSwitch = (mm > 0) == (ADV_HOME_DIR > 0);
  runMove(true, lround(mm * ADV_STEPS_PER_MM), advSpeed * ADV_STEPS_PER_MM,
          towardSwitch ? PIN_ADV_HOME : -1, HIGH);
  String why = sensorHit ? " (limit switch hit)" : aborted ? " (stopped)" : "";
  reply("advance at " + sgn(advMm(), 2) + " mm" + why);
}

void jogRot(double deg) {
  if (!drvOn) { reply("err drivers off: send e"); return; }
  if (fabs(deg) > ROT_JOG_MAX) { deg = deg > 0 ? ROT_JOG_MAX : -ROT_JOG_MAX; reply("capped to 90 deg"); }
  if (fabs(rotDeg() + deg) > ROT_WIND_LIMIT) { reply("err past the 370 deg cable limit"); return; }
  runMove(false, lround(deg * ROT_STEPS_PER_DEG), rotSpeed * ROT_STEPS_PER_DEG);
  reply("rotation at " + sgn(rotDeg(), 1) + " deg" + (aborted ? " (stopped)" : ""));
}

void waitMs(uint32_t ms) { for (uint32_t t0 = millis(); millis() - t0 < ms;) { service(); delay(1); } }

void servoBurst(int dir) {
  if (dir < 0 && !backAllowed()) return;
  if (dir > 0 && encHave && tipCounts() >= tipMax) { reply("err at the max extension: servo forward blocked"); return; }
  servoWriteUs(neutralUs + dir * speedUs);
  waitMs(stepMs);
  servoWriteUs(neutralUs);
  reply(dir > 0 ? "servo burst fwd" : "servo burst back");
}

void servoDeg(float deg) {  // closed loop on the AS5600, with a 10 s time-out
  int last; char mag;
  if (!encRead(last, mag)) { reply("err encoder not answering: use f / b"); return; }
  long travelled = 0, target = lround(deg * 4096.0 / 360.0);
  int dir = target >= 0 ? 1 : -1;
  if (dir < 0 && !backAllowed()) return;
  if (dir > 0 && encHave && tipCounts() >= tipMax) { reply("err at the max extension: servo forward blocked"); return; }
  bool stopped = false;
  backTripped = false;
  uint32_t t0 = millis();
  servoWriteUs(neutralUs + dir * speedUs);
  while (labs(travelled) < labs(target)) {
    if (millis() - t0 > 10000) { stopped = true; break; }
    if (backTripped) { stopped = true; break; }  // floor guard cut it
    if (takeStopRequest()) { stopped = true; break; }
    service();
    delay(5);
    int now;
    if (!encRead(now, mag)) continue;
    int dd = now - last;  // unwrap across 0 / 4095
    if (dd > 2048) dd -= 4096;
    if (dd < -2048) dd += 4096;
    travelled += dd; last = now;
  }
  servoWriteUs(neutralUs);
  String s = "servo moved " + sgn(travelled * 360.0 / 4096, 1) + " deg";
  if (stopped) s += " (stopped/time-out)";
  if (travelled != 0 && ((travelled > 0) != (dir > 0))) s += " encoder runs reversed";
  reply(s);
}

// ---------------------------------------------------------------- press (12/7)
// Drive back until the tip is at most `target` counts above the floor. Returns false on stop.
bool retractTo(long target) {
  if (target < FLOOR_MARGIN) target = FLOOR_MARGIN;
  encTrack();
  if (tipCounts() <= target) return true;
  if (!backAllowed()) return true;
  backTripped = false; quietGuard = true;
  bool ok = true;
  uint32_t t0 = millis();
  servoWriteUs(neutralUs - speedUs);
  for (;;) {
    service();
    encTrack();
    if (tipCounts() <= target || backTripped) break;
    if (millis() - t0 > PRESS_TIMEOUT_MS) { reply("err retract time-out"); break; }
    if (takeStopRequest()) { ok = false; break; }
    delay(2);
  }
  servoWriteUs(neutralUs);
  quietGuard = false;
  waitMs(80);  // let it coast to a stop before the tip is reported
  encTrack();
  return ok;
}

// Drive forward until the tip is `target` counts above the floor (at most the max), then hold at neutral.
void extendTo(long target) {
  if (!encHave) { reply("err encoder not answering: can't extend safely"); return; }
  if (target > tipMax) target = tipMax;
  encTrack();
  if (tipCounts() >= target) { reply("extended, tip " + String(tipCounts()) + " counts above the floor"); return; }
  backTripped = false; quietGuard = true;
  uint32_t t0 = millis();
  servoWriteUs(neutralUs + speedUs);
  for (;;) {
    service();
    encTrack();
    if (tipCounts() >= target || backTripped) break;
    if (millis() - t0 > PRESS_TIMEOUT_MS) { reply("err extend time-out"); break; }
    if (takeStopRequest()) break;
    delay(2);
  }
  servoWriteUs(neutralUs);
  quietGuard = false;
  waitMs(80);
  encTrack();
  reply("extended, tip " + String(tipCounts()) + " counts above the floor");
}

void pressOnce(long fLim, long dLim) {
  if (!encHave) { reply("err encoder not answering: can't press safely"); return; }
  if (!hxOk) { reply("err load cell not ready"); return; }
  if (tareLeft > 0) { reply("err tare still running"); return; }
  encTrack();
  const long acc0 = encAcc, tip0 = tipCounts();
  long travel = 0, contactAt = -1, peak = 0;
  char why = 't';
  const uint32_t t0 = millis();
  if (tip0 >= tipMax) { reply("err at the max extension: retract first (kr)"); return; }
  hxNew = false;
  quietGuard = true;
  servoWriteUs(neutralUs + speedUs);
  for (;;) {
    service();
    encTrack();
    travel = encSign ? encSign * (encAcc - acc0) : labs(encAcc - acc0);
    if (tipCounts() >= tipMax) { why = 'm'; break; }
    if (hxNew) {
      hxNew = false;
      long L = hxRaw - hxOffset, aL = labs(L);
      if (aL > peak) peak = aL;
      if (contactAt < 0 && aL >= contactCounts) contactAt = travel;
      sendLine("P," + String(millis() - t0) + "," + String(travel) + "," + String(L) + "\n");
      if (aL >= fLim) { why = 'f'; break; }
    }
    if (contactAt >= 0 && travel - contactAt >= dLim) { why = 'd'; break; }
    if (travel >= PRESS_MAX_TRAVEL) { why = 'm'; break; }
    if (millis() - t0 > PRESS_TIMEOUT_MS) { why = 't'; break; }
    if (takeStopRequest()) { why = 's'; break; }
    delay(2);
  }
  servoWriteUs(neutralUs);
  quietGuard = false;
  if (why != 's') {
    if (!encSign) reply("err direction not learned on this push: tip left where it is (send kr after one f)");
    else if (!retractTo(tip0)) why = 's';
  }
  reply("K," + String(travel) + "," + String(contactAt) + "," + String(peak) + "," + String(why) + "," + String(tipCounts()));
}

// ---------------------------------------------------------------- status, commands
void sendStatus(uint32_t now) {
  int enc; char mag;
  encRead(enc, mag);
  String flags;
  if (drvOn) flags += 'E';
  if (advHomed) flags += 'A';
  if (rotHomed) flags += 'R';
  if (digitalRead(PIN_ADV_HOME) == HIGH) flags += 'a';
  if (digitalRead(PIN_ROT_HOME) == HIGH) flags += 'r';
  if (!flags.length()) flags = "-";
  String s = "S," + String(statusCount++) + "," + String(now) + "," + String(lround(rotDeg() * 10)) + "," +
             String(lround(advMm() * 100)) + "," + flags + "," + String(enc) + "," + String(mag) + "," +
             (hxOk ? String(hxRaw - hxOffset) : String("x")) + "," + String(servoUs) + "," +
             (encHave ? String(tipCounts()) : String("x")) + "," + String(encSign) + "," +
             String(lround(advSpeed * 10)) + "," + String(lround(rotSpeed)) + "," + String(speedUs) + "," + String(tipMax) + "\n";
  sendLine(s);
  if (serialStatus) Serial.print(s);
}

void service() {
  if (connected && !wasConnected) { wasConnected = true; statusCount = 0; nextStatus = millis() + 500; Serial.println("# client connected"); }
  if (!connected && wasConnected) { wasConnected = false; Serial.println("# client disconnected, advertising again"); BLEDevice::startAdvertising(); }
  if (pongPending) { pongPending = false; sendLine(pongText); }
  hxPoll();
  if (millis() - encTried >= 4) encTrack();  // floor guard runs all the time
  uint32_t now = millis();
  if ((int32_t)(now - nextStatus) >= 0) { nextStatus = now + STATUS_PERIOD_MS; sendStatus(now); }
}

// While something is moving, only "s" is accepted; anything else is answered "busy".
bool takeStopRequest() {
  bool stop = false;
  if (cmdPending) {
    cmdPending = false;
    String c = cmdText; c.trim();
    if (c == "s") stop = true; else reply("err busy (s stops)");
  }
  if (Serial.available()) {
    String c = Serial.readStringUntil('\n'); c.trim();
    if (c == "s") stop = true; else if (c.length()) reply("err busy (s stops)");
  }
  return stop;
}

void handle(String cmd) {
  cmd.trim();
  if (!cmd.length()) return;
  char c0 = cmd[0];
  String rest = cmd.substring(1); rest.trim();
  long iarg = rest.toInt();
  float farg = rest.toFloat();

  if (cmd == "e") { drivers(true); reply("drivers on"); }
  else if (cmd == "o") { drivers(false); reply("drivers off (re-home after)"); }
  else if (cmd == "s") reply("idle");
  else if (cmd == "h") { if (homeAdv()) homeRot(); }
  else if (cmd == "ha") homeAdv();
  else if (cmd == "hr") homeRot();
  else if (c0 == 'a' && rest.length()) jogAdv(farg);
  else if (c0 == 'r' && rest.length()) jogRot(farg);
  else if (cmd == "f") servoBurst(+1);
  else if (cmd == "b") servoBurst(-1);
  else if (c0 == 'g' && rest.length()) servoDeg(farg);
  else if (cmd.startsWith("va ")) { advSpeed = constrain(cmd.substring(3).toFloat(), 0.5, 6.0); reply("advance speed " + String(advSpeed, 1) + " mm/s"); }
  else if (cmd.startsWith("vr ")) { rotSpeed = constrain(cmd.substring(3).toFloat(), 3.0, 45.0); reply("rotation speed " + String(rotSpeed, 1) + " deg/s"); }
  else if (cmd == "km") reply("max extension " + String(tipMax) + " counts");
  else if (cmd.startsWith("km ")) {
    long v = cmd.substring(3).toInt();
    if (v < FLOOR_MARGIN + 20 || v > PRESS_MAX_TRAVEL) reply("err max extension must be " + String(FLOOR_MARGIN + 20) + ".." + String(PRESS_MAX_TRAVEL) + " counts");
    else { tipMax = v; prefs.putLong("tipMax", tipMax); reply("max extension " + String(tipMax) + " counts"); }
  }
  else if (cmd == "ke") extendTo(tipMax);
  else if (cmd.startsWith("ke ")) extendTo(cmd.substring(3).toInt());
  else if (cmd == "kr") { retractTo(FLOOR_MARGIN); reply("retracted, tip " + String(tipCounts()) + " counts above the floor"); }
  else if (cmd.startsWith("kc ")) { contactCounts = constrain(cmd.substring(3).toInt(), 50, 5000000); prefs.putLong("contact", contactCounts); reply("contact at " + String(contactCounts) + " counts"); }
  else if (c0 == 'k') {
    int sp = rest.indexOf(' ');
    long fLim = sp > 0 ? rest.substring(0, sp).toInt() : 30000, dLim = sp > 0 ? rest.substring(sp + 1).toInt() : 350;
    pressOnce(fLim > 0 ? fLim : 30000, dLim > 0 ? dLim : 350);
  }
  else if (c0 == 'v' && iarg > 0) { speedUs = constrain((int)iarg, 5, 400); reply("servo offset " + String(speedUs) + " us"); }
  else if (c0 == 'd' && iarg > 0) { stepMs = constrain((int)iarg, 10, 2000); reply("servo burst " + String(stepMs) + " ms"); }
  else if (c0 == 'n' && iarg > 0) { neutralUs = constrain((int)iarg, 1300, 1700); servoWriteUs(neutralUs); reply("servo neutral " + String(neutralUs) + " us"); }
  else if (cmd == "c") { servoWriteUs(neutralUs); reply("servo at neutral"); }
  else if (cmd == "x") { servoWriteUs(0); reply("servo limp"); }
  else if (cmd == "t") startTare();
  else if (cmd == "i") i2cScan();
  else if (cmd == "p") { serialStatus = !serialStatus; reply(serialStatus ? "serial status on" : "serial status off"); }
  else reply("err unknown: " + cmd);
}

// ---------------------------------------------------------------- setup / loop
void setup() {
  // First thing: drivers off. The rev C driver board has no EN pull-up.
  pinMode(PIN_DRV_EN, OUTPUT); digitalWrite(PIN_DRV_EN, HIGH);
  for (int p : {PIN_ADV_STEP, PIN_ADV_DIR, PIN_ROT_STEP, PIN_ROT_DIR}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  pinMode(PIN_ADV_HOME, INPUT_PULLUP);  // NC to GND: LOW = clear, HIGH = pressed or broken wire
  pinMode(PIN_ROT_HOME, INPUT_PULLUP);  // LM393 drives it: HIGH = vane in slot
  pinMode(PIN_HX_DOUT, INPUT);
  pinMode(PIN_HX_SCK, OUTPUT); digitalWrite(PIN_HX_SCK, LOW);
  ledcAttach(PIN_SERVO, SERVO_HZ, SERVO_BITS);
  servoWriteUs(0);  // no pulses until asked

  Serial.begin(115200);
  prefs.begin("palp", false);
  tipMax = prefs.getLong("tipMax", TIP_MAX_DEFAULT);
  contactCounts = prefs.getLong("contact", 1500);
  Serial.setTimeout(50);
  Wire.begin(PIN_SDA, PIN_SCL, 100000);
  Wire.setTimeOut(20);
  encTrack();  // the floor: the rack is fully retracted at power-up

  stepTimer = timerBegin(1000000);  // 1 MHz tick
  timerAttachInterrupt(stepTimer, &onStepTimer);
  timerStop(stepTimer);

  BLEDevice::init(BLE_NAME);
  BLEDevice::setMTU(247);
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCb());
  BLEService *svc = server->createService(NUS_SERVICE);
  tx = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  tx->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(
      NUS_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCb());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(NUS_SERVICE);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();

  startTare();
  Serial.printf("# PalpMapper ready, advertising as \"%s\". Drivers off, nothing homed.\n", BLE_NAME);
  if (digitalRead(PIN_ADV_HOME) == HIGH) Serial.println("# advance switch reads HIGH at boot: pressed or broken wire");
  if (!encHave) Serial.println("# encoder not answering at boot: the servo floor is set at the first good reading");
  else Serial.printf("# servo floor: encoder %d at boot\n", encLast);
  Serial.printf("# max extension: %ld counts above the floor\n", tipMax);
}

void loop() {
  service();
  if (cmdPending) { cmdPending = false; String c = cmdText; handle(c); }
  if (Serial.available()) handle(Serial.readStringUntil('\n'));
  delay(1);
}
