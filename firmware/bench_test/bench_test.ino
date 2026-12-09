// ME 571 palpation mapper: whole-system bench test (sensor_test + A4988 jog), 2026-12-05.
// Board: ESP32-S3-DevKitC-1, rev C wiring. Serial Monitor 115200 baud, line ending "Newline".
// On boot: I2C scan, load-cell tare, then the ROTATION axis homes itself on S2 (LM393) after a
// 3 s countdown (any key skips). The ADVANCE axis never homes: S1 is not wired yet.
// Prints every sensor 5x a second while idle ("p" pauses the stream). Any key stops a move.
//
// Steppers:  e          drivers on (both lock)        o        drivers off (free, ~0 A)
//            a 5        advance +5 mm (max 10 per command, 2 mm/s; a -5 = back)
//            r 30       rotate +30 deg (max 90 per command, 15 deg/s; net wind limit 370 deg)
//            h          home rotation again
// Servo (continuous rotation, from sensor_test):
//            f / b      one burst forward / back      g 30     move +30 deg on the AS5600
//            v 100      burst speed offset (us)       d 120    burst length (ms)
//            n 1500     neutral (stop) pulse          c        hold neutral    x   servo limp
// Other:     t  tare load cell    i  I2C scan    p  pause/resume printing    ?  this help
//
// Pins: STEP 4/7, DIR 5/15, EN 6 (shared, active low), S2 GPIO18, AS5600 SDA 8 / SCL 9,
// HX711 DOUT 12 / SCK 13, servo GPIO16. S1 (GPIO14) is not wired and is not printed.

#include <Wire.h>

const int PIN_ADV_STEP = 4, PIN_ADV_DIR = 5, PIN_DRV_EN = 6, PIN_ROT_STEP = 7, PIN_ROT_DIR = 15;
const int PIN_SERVO = 16, PIN_ROT_HOME = 18, PIN_ADV_HOME = 14;  // 12/6: briefly 21, back on 14 (breakout's GPIO21 terminal is dead)
const int PIN_SDA = 8, PIN_SCL = 9, PIN_HX_DOUT = 12, PIN_HX_SCK = 13;
const uint8_t AS5600_ADDR = 0x36;

// ---------------------------------------------------------------- servo (LEDC, 50 Hz, 14-bit)
const int SERVO_HZ = 50, SERVO_BITS = 14;
const int SERVO_MIN_US = 600, SERVO_MAX_US = 2400;
int servoUs = 0;  // 0 = no pulses

void servoWriteUs(int us) {
  if (us <= 0) {  // stop pulses
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWrite(PIN_SERVO, 0);
#else
    ledcWrite(0, 0);
#endif
    servoUs = 0;
    return;
  }
  us = constrain(us, SERVO_MIN_US, SERVO_MAX_US);
  uint32_t duty = (uint32_t)((uint64_t)us * ((1UL << SERVO_BITS) - 1) * SERVO_HZ / 1000000UL);
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_SERVO, duty);
#else
  ledcWrite(0, duty);
#endif
  servoUs = us;
}

// ---------------------------------------------------------------- HX711 (bit-banged, channel A, gain 128)
long hxOffset = 0;
bool hxRead(long &out) {
  uint32_t t0 = millis();
  while (digitalRead(PIN_HX_DOUT) == HIGH) {  // not ready yet (80 Hz -> ~12 ms)
    if (millis() - t0 > 150) return false;
  }
  uint32_t v = 0;
  noInterrupts();
  for (int i = 0; i < 24; i++) {
    digitalWrite(PIN_HX_SCK, HIGH); delayMicroseconds(1);
    v = (v << 1) | (digitalRead(PIN_HX_DOUT) ? 1 : 0);
    digitalWrite(PIN_HX_SCK, LOW); delayMicroseconds(1);
  }
  digitalWrite(PIN_HX_SCK, HIGH); delayMicroseconds(1);  // 25th pulse: channel A, gain 128 next time
  digitalWrite(PIN_HX_SCK, LOW);
  interrupts();
  if (v & 0x800000) v |= 0xFF000000;  // sign-extend 24 -> 32 bits
  out = (long)(int32_t)v;
  return true;
}
void hxTare() {
  long sum = 0, v; int n = 0;
  for (int i = 0; i < 10; i++) if (hxRead(v)) { sum += v; n++; }
  if (n) { hxOffset = sum / n; Serial.printf("# tared, offset %ld (%d samples)\n", hxOffset, n); }
  else Serial.println("# tare failed: HX711 not answering (DOUT never went low)");
}

// ---------------------------------------------------------------- AS5600
int i2cRead(uint8_t reg, uint8_t *buf, int n) {
  Wire.beginTransmission(AS5600_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(AS5600_ADDR, (uint8_t)n) != n) return -1;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return n;
}
void i2cScan() {
  Serial.print("# I2C scan:");
  int found = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { Serial.printf(" 0x%02X", a); found++; }
  }
  Serial.println(found ? (found == 1 ? "  (expect 0x36 = AS5600)" : "") : " nothing (check SDA/SCL, 3V3, pull-ups)");
}

// ---------------------------------------------------------------- steppers (A4988, 1/16 step)
const bool ADV_INVERT = false;   // 12/6: + = away from the limit switch (was true on 12/5)
const bool ROT_INVERT = false;   // flip if "r 30" turns the wrong way
const int ROT_HOME_DIR = +1;     // homing approaches the slot moving in +r; flip to -1 if needed
const double ADV_STEPS_PER_MM = 400.0;            // 3200 / 8 mm T8 lead
const double ROT_STEPS_PER_DEG = 12800.0 / 360.0;  // 3200 x 4:1 printed gear
const double ADV_SPEED_MM_S = 2.0, ROT_SPEED_DEG_S = 15.0, ROT_SLOW_DEG_S = 3.0;
const double ADV_MAX_MM_PER_CMD = 10.0, ROT_MAX_DEG_PER_CMD = 90.0, ROT_WIND_LIMIT_DEG = 370.0;

bool drvOn = false, rotHomed = false, aborted = false, printOn = true;
long advPos = 0, rotPos = 0;  // microsteps; advance from power-up, rotation from home

void drivers(bool on) {
  digitalWrite(PIN_DRV_EN, on ? LOW : HIGH);
  if (on && !drvOn) delay(5);
  drvOn = on;
}

// Step n microsteps (sign = direction). stopWhen: -1 never, 0/1 stop once S2 reads that level
// 3 times in a row. Any key aborts. Returns the signed steps actually taken.
long pulse(int stepPin, int dirPin, bool inv, long n, double sps, int stopWhen = -1) {
  aborted = false;
  if (n == 0) return 0;
  digitalWrite(dirPin, ((n > 0) != inv) ? HIGH : LOW);
  delayMicroseconds(5);
  uint32_t period = (uint32_t)(1e6 / sps);
  long count = labs(n), i = 0;
  int same = 0;
  for (; i < count; i++) {
    if (stopWhen >= 0) {
      if (digitalRead(PIN_ROT_HOME) == stopWhen) { if (++same >= 3) break; }
      else same = 0;
    }
    digitalWrite(stepPin, HIGH); delayMicroseconds(5);
    digitalWrite(stepPin, LOW);  delayMicroseconds(period - 5);
    if (Serial.available()) { while (Serial.available()) Serial.read(); aborted = true; i++; break; }
    if ((i & 1023) == 1023) yield();
  }
  return n > 0 ? i : -i;
}
long rotSteps(double deg, double degPerS, int stopWhen = -1) {
  long m = pulse(PIN_ROT_STEP, PIN_ROT_DIR, ROT_INVERT, lround(deg * ROT_STEPS_PER_DEG),
                 degPerS * ROT_STEPS_PER_DEG, stopWhen);
  rotPos += m;
  return m;
}

void moveAdv(double mm) {
  if (!drvOn) { Serial.println("# drivers are off: send e first"); return; }
  if (fabs(mm) > ADV_MAX_MM_PER_CMD) {
    mm = mm > 0 ? ADV_MAX_MM_PER_CMD : -ADV_MAX_MM_PER_CMD;
    Serial.printf("# capped to %.0f mm per command (no advance home switch yet)\n", mm);
  }
  long m = pulse(PIN_ADV_STEP, PIN_ADV_DIR, ADV_INVERT, lround(mm * ADV_STEPS_PER_MM),
                 ADV_SPEED_MM_S * ADV_STEPS_PER_MM);
  advPos += m;
  Serial.printf("# advance %+.2f mm%s, now %+.2f mm from power-up (not homed)\n",
                m / ADV_STEPS_PER_MM, aborted ? " (stopped)" : "", advPos / ADV_STEPS_PER_MM);
}

void moveRot(double deg) {
  if (!drvOn) { Serial.println("# drivers are off: send e first"); return; }
  if (fabs(deg) > ROT_MAX_DEG_PER_CMD) {
    deg = deg > 0 ? ROT_MAX_DEG_PER_CMD : -ROT_MAX_DEG_PER_CMD;
    Serial.printf("# capped to %.0f deg per command\n", deg);
  }
  double target = rotPos / ROT_STEPS_PER_DEG + deg;
  if (fabs(target) > ROT_WIND_LIMIT_DEG) {
    Serial.printf("# refused: would reach %+.0f deg, past the %.0f deg cable wind limit\n", target, ROT_WIND_LIMIT_DEG);
    return;
  }
  long m = rotSteps(deg, ROT_SPEED_DEG_S);
  Serial.printf("# rotate %+.1f deg%s, now %+.1f deg %s\n", m / ROT_STEPS_PER_DEG,
                aborted ? " (stopped)" : "", rotPos / ROT_STEPS_PER_DEG, rotHomed ? "from home" : "from power-up (not homed)");
}

// Always approach the slot from the same side, stop on the LOW->HIGH edge, back off, re-approach slowly.
bool homeRot() {
  drivers(true);
  rotHomed = false;
  const int d = ROT_HOME_DIR;
  Serial.println("# homing rotation (any key aborts)");
  if (digitalRead(PIN_ROT_HOME) == HIGH) {  // vane already in the slot: back out first
    rotSteps(-d * 30.0, ROT_SPEED_DEG_S, LOW);
    if (aborted) { Serial.println("# homing aborted"); return false; }
    if (digitalRead(PIN_ROT_HOME) == HIGH) { Serial.println("# homing failed: S2 still HIGH after 30 deg back-off (check S2)"); return false; }
    rotSteps(-d * 5.0, ROT_SPEED_DEG_S);
  }
  rotSteps(d * 370.0, ROT_SPEED_DEG_S, HIGH);  // fast search
  if (aborted) { Serial.println("# homing aborted"); return false; }
  if (digitalRead(PIN_ROT_HOME) != HIGH) { Serial.println("# homing failed: slot not found in 370 deg (12 V on? vane reaching the slot?)"); return false; }
  rotSteps(-d * 5.0, ROT_SPEED_DEG_S);          // back off
  if (digitalRead(PIN_ROT_HOME) == HIGH) Serial.println("# warning: still HIGH after 5 deg back-off");
  rotSteps(d * 10.0, ROT_SLOW_DEG_S, HIGH);     // slow re-approach
  if (aborted || digitalRead(PIN_ROT_HOME) != HIGH) { Serial.println("# homing failed on the slow pass"); return false; }
  rotPos = 0;
  rotHomed = true;
  Serial.println("# rotation homed: 0 deg (drivers stay on, holding)");
  return true;
}

// ---------------------------------------------------------------- setup / loop
void setup() {
  // Driver lines first: EN high = A4988s off (they are unplugged anyway), STEP/DIR low.
  digitalWrite(PIN_DRV_EN, HIGH); pinMode(PIN_DRV_EN, OUTPUT); digitalWrite(PIN_DRV_EN, HIGH);
  for (int p : {PIN_ADV_STEP, PIN_ADV_DIR, PIN_ROT_STEP, PIN_ROT_DIR}) { digitalWrite(p, LOW); pinMode(p, OUTPUT); }

  pinMode(PIN_ADV_HOME, INPUT_PULLUP);  // S1: NC to GND -> LOW at rest, HIGH when pressed (or wire broken)
  pinMode(PIN_ROT_HOME, INPUT_PULLUP);  // S2 LM393 DO
  pinMode(PIN_HX_DOUT, INPUT);
  pinMode(PIN_HX_SCK, OUTPUT); digitalWrite(PIN_HX_SCK, LOW);

#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(PIN_SERVO, SERVO_HZ, SERVO_BITS);
#else
  ledcSetup(0, SERVO_HZ, SERVO_BITS); ledcAttachPin(PIN_SERVO, 0);
#endif
  servoWriteUs(0);  // no pulses until you ask

  Serial.begin(115200);
  delay(1500);
  Serial.println("\n# ME 571 bench test. Steppers: e o a<mm> r<deg> h | servo: f b g v d n c x | t i p ?");
  Wire.begin(PIN_SDA, PIN_SCL, 100000);
  Wire.setTimeOut(20);
  i2cScan();
  hxTare();

  Serial.println("# homing rotation in 3 s (any key skips; needs 12 V on)");
  bool skip = false;
  for (uint32_t t0 = millis(); millis() - t0 < 3000;)
    if (Serial.available()) { while (Serial.available()) Serial.read(); skip = true; break; }
  if (skip) Serial.println("# homing skipped: send h when ready");
  else homeRot();
}

int s1Count = 0, s2Count = 0;
bool s1Last = false, s2Last = false;
uint32_t s1Since = 0, s2Since = 0;
bool s1Stable = false, s2Stable = false;

void debounce(bool raw, bool &last, uint32_t &since, bool &stable, int &count) {
  uint32_t now = millis();
  if (raw != last) { last = raw; since = now; }
  if (raw != stable && now - since >= 20) { stable = raw; if (stable) count++; }
}

// ---------------------------------------------------------------- slow moves for a continuous servo
int neutralUs = 1500, speedUs = 100, stepMs = 120;  // 100 us: at 40 the back direction stays in the dead band (12/5)

int encRaw() {  // 0..4095, or -1
  uint8_t b[2];
  if (i2cRead(0x0C, b, 2) != 2) return -1;
  return ((b[0] & 0x0F) << 8) | b[1];
}

void stepServo(int dir) {  // dir +1 / -1
  servoWriteUs(neutralUs + dir * speedUs);
  delay(stepMs);
  servoWriteUs(neutralUs);
}

void moveDeg(float deg) {  // closed loop on the AS5600, slow, with a time-out
  int last = encRaw();
  if (last < 0) { Serial.println("# g: encoder not answering, use f / b"); return; }
  long travelled = 0, target = lround(deg * 4096.0 / 360.0);
  int dir = target >= 0 ? 1 : -1;
  uint32_t t0 = millis();
  servoWriteUs(neutralUs + dir * speedUs);
  while (labs(travelled) < labs(target)) {
    if (millis() - t0 > 10000 || Serial.available()) { Serial.println("# g: stopped (time-out or key)"); break; }
    delay(5);
    int now = encRaw();
    if (now < 0) continue;
    int d = now - last;  // unwrap across 0 / 4095
    if (d > 2048) d -= 4096;
    if (d < -2048) d += 4096;
    travelled += d; last = now;
  }
  servoWriteUs(neutralUs);
  Serial.printf("# g: moved %.1f deg (asked %.1f)%s\n", travelled * 360.0 / 4096, deg,
                (travelled != 0 && ((travelled > 0) != (dir > 0))) ? " -- encoder runs the other way: use g with the opposite sign" : "");
}

void handleSerial() {
  static String line;
  while (Serial.available()) {
    char ch = Serial.read();
    if (ch == '\r') continue;
    if (ch != '\n') { line += ch; continue; }
    line.trim();
    char c0 = line.length() ? line[0] : 0;
    long arg = line.length() > 1 ? line.substring(1).toInt() : 0;
    if (line == "f") stepServo(+1);
    else if (line == "b") stepServo(-1);
    else if (c0 == 'g') moveDeg(line.substring(1).toFloat());
    else if (c0 == 'v' && arg > 0) speedUs = constrain((int)arg, 5, 400);
    else if (c0 == 'd' && arg > 0) stepMs = constrain((int)arg, 10, 2000);
    else if (c0 == 'n' && arg > 0) { neutralUs = constrain((int)arg, 1300, 1700); servoWriteUs(neutralUs); }
    else if (line == "c") servoWriteUs(neutralUs);
    else if (line == "x") servoWriteUs(0);
    else if (line == "e") { drivers(true);  Serial.println("# drivers ON (holding)"); }
    else if (line == "o") { drivers(false); Serial.println("# drivers OFF (free)"); }
    else if (c0 == 'a') moveAdv(line.substring(1).toFloat());
    else if (c0 == 'r') moveRot(line.substring(1).toFloat());
    else if (line == "h") homeRot();
    else if (line == "p") { printOn = !printOn; Serial.println(printOn ? "# printing ON" : "# printing paused"); }
    else if (line == "?") Serial.println("# e o | a <mm> (<=10) | r <deg> (<=90) | h | f b g<deg> v<us> d<ms> n<us> c x | t i p");
    else if (line == "t") hxTare();
    else if (line == "i") i2cScan();
    if (line.length()) Serial.printf("# servo %s | neutral %d us, speed +/-%d us, step %d ms\n",
                                     servoUs ? (String(servoUs) + " us").c_str() : "off", neutralUs, speedUs, stepMs);
    line = "";
  }
}

void loop() {
  handleSerial();
  bool s1 = digitalRead(PIN_ADV_HOME), s2 = digitalRead(PIN_ROT_HOME);
  debounce(s1, s1Last, s1Since, s1Stable, s1Count);
  debounce(s2, s2Last, s2Since, s2Stable, s2Count);

  static uint32_t lastPrint = 0;
  if (!printOn || millis() - lastPrint < 200) return;
  lastPrint = millis();

  uint8_t b[2], st = 0, agc = 0;
  int raw = -1;
  bool encOk = i2cRead(0x0C, b, 2) == 2;  // RAW ANGLE, 12 bits
  if (encOk) raw = ((b[0] & 0x0F) << 8) | b[1];
  if (encOk && i2cRead(0x0B, &st, 1) == 1 && i2cRead(0x1A, &agc, 1) == 1) {}
  const char *mag = !encOk ? "no answer" : (st & 0x20) ? ((st & 0x10) ? "WEAK" : (st & 0x08) ? "STRONG" : "ok") : "NONE";

  long hx = 0;
  bool hxOk = hxRead(hx);

  Serial.printf("ROT %+7.1f deg%s | ADV %+6.2f mm | drv %s | S2 %s (n=%d) | enc ",
                rotPos / ROT_STEPS_PER_DEG, rotHomed ? "" : "*", advPos / ADV_STEPS_PER_MM,
                drvOn ? "ON " : "off", s2Stable ? "HIGH" : "low ", s2Count);
  if (encOk) Serial.printf("%4d (%6.1f deg) magnet %s agc %3d", raw, raw * 360.0 / 4096, mag, agc);
  else Serial.print("--- no answer at 0x36 ---");
  if (hxOk) Serial.printf(" | load %8ld raw %8ld", hx - hxOffset, hx);
  else Serial.print(" | load --- HX711 not ready ---");
  Serial.printf(" | servo %s\n", servoUs ? (String(servoUs) + "us").c_str() : "off");
}
