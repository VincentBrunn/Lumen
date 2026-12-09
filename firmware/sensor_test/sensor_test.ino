// ME 571 palpation mapper: sensor + servo bench test (no libraries, no motor drivers).
// Board: ESP32-S3-DevKitC-1, rev C wiring. Prints every sensor 5x a second; the servo
// only moves when you send a command over Serial (115200 baud, newline).
//
// The servo is a CONTINUOUS-rotation one: the pulse sets speed, not position. 1500 us (the
// "neutral") is stop; further from it is faster. So it moves in short, slow bursts:
//
// Commands:  f / b     one step forward / back: neutral +/- SPEED us for STEP ms, then stop
//            g 30      move +30 deg (or g -30) on the AS5600, slowly, then stop (10 s time-out)
//            v 40      set SPEED offset in us (default 40; small = slow; below ~20 it may not move)
//            d 120     set STEP length in ms (default 120)
//            n 1500    set the neutral (stop) pulse; tune it until the servo sits still on "c"
//            c         hold at neutral (should not move)
//            x         stop pulses (servo goes limp)
//            t         tare the load cell
//            i         I2C scan again
//
// Pins (same as firmware/lib/pm_config): S1 GPIO14, S2 (LM393) GPIO18, AS5600 SDA 8 / SCL 9,
// HX711 DOUT 12 / SCK 13, servo GPIO16. Drivers: STEP 4/7, DIR 5/15, EN 6 (held off here).

#include <Wire.h>

const int PIN_ADV_STEP = 4, PIN_ADV_DIR = 5, PIN_DRV_EN = 6, PIN_ROT_STEP = 7, PIN_ROT_DIR = 15;
const int PIN_SERVO = 16, PIN_ROT_HOME = 18, PIN_ADV_HOME = 14;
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
  Serial.println("\n# ME 571 sensor test (continuous servo). Commands: f, b, g <deg>, v <us>, d <ms>, n <us>, c, x, t, i");
  Wire.begin(PIN_SDA, PIN_SCL, 100000);
  Wire.setTimeOut(20);
  i2cScan();
  hxTare();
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
int neutralUs = 1500, speedUs = 40, stepMs = 120;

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
  if (millis() - lastPrint < 200) return;
  lastPrint = millis();

  uint8_t b[2], st = 0, agc = 0;
  int raw = -1;
  bool encOk = i2cRead(0x0C, b, 2) == 2;  // RAW ANGLE, 12 bits
  if (encOk) raw = ((b[0] & 0x0F) << 8) | b[1];
  if (encOk && i2cRead(0x0B, &st, 1) == 1 && i2cRead(0x1A, &agc, 1) == 1) {}
  const char *mag = !encOk ? "no answer" : (st & 0x20) ? ((st & 0x10) ? "WEAK" : (st & 0x08) ? "STRONG" : "ok") : "NONE";

  long hx = 0;
  bool hxOk = hxRead(hx);

  Serial.printf("S1 %s (n=%d) | S2 %s (n=%d) | enc ", s1Stable ? "PRESSED" : "rest   ", s1Count, s2Stable ? "HIGH" : "low ", s2Count);
  if (encOk) Serial.printf("%4d (%6.1f deg) magnet %s agc %3d", raw, raw * 360.0 / 4096, mag, agc);
  else Serial.print("--- no answer at 0x36 ---");
  if (hxOk) Serial.printf(" | load %8ld raw %8ld", hx - hxOffset, hx);
  else Serial.print(" | load --- HX711 not ready ---");
  Serial.printf(" | servo %s\n", servoUs ? (String(servoUs) + "us").c_str() : "off");
}
