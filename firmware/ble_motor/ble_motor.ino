// ME 571 palpation mapper: BLE link + one-motor jog, 2026-12-05.
// Board: ESP32-S3-DevKitC-1, Arduino core esp32 3.2.0. Same BLE link as ble_test
// ("PalpMapper", Nordic UART Service, 20 Hz "<count>,<millis>" stream, "p,<x>" echo).
//
// Added: jog either stepper over BLE (or USB serial, 115200). Steps come from a hardware timer
// interrupt, so the counter keeps streaming while a motor moves.
//   e        drivers on (motor locks)       o        drivers off (free)
//   a 5      advance +5 mm  (max 10 per command, 2 mm/s)
//   r 30     rotate +30 deg (max 90 per command, 15 deg/s, +/-370 deg net from power-up)
//   s        stop the current move
// Replies (each under 20 bytes): "en on", "en off", "go a +5.00mm", "done a +5.00mm", "err ...".
// Drivers start OFF. Neither axis homes in this sketch.

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include "driver/gpio.h"

#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

const char *BLE_NAME = "PalpMapper";
const uint32_t SEND_PERIOD_MS = 50;

const int PIN_ADV_STEP = 4, PIN_ADV_DIR = 5, PIN_DRV_EN = 6, PIN_ROT_STEP = 7, PIN_ROT_DIR = 15;

// Same values as bench_test (validated 12/5)
const bool ADV_INVERT = true, ROT_INVERT = false;
const double ADV_STEPS_PER_MM = 400.0, ROT_STEPS_PER_DEG = 12800.0 / 360.0;
const double ADV_SPEED_MM_S = 2.0, ROT_SPEED_DEG_S = 15.0;
const double ADV_MAX_MM = 10.0, ROT_MAX_DEG = 90.0, ROT_WIND_LIMIT_DEG = 370.0;

// ---------------------------------------------------------------- BLE
BLEServer *server = nullptr;
BLECharacteristic *tx = nullptr;
volatile bool connected = false;
bool wasConnected = false;
uint32_t counter = 0, nextSend = 0;

volatile bool pongPending = false, cmdPending = false;
String pongText, cmdText;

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

void reply(const String &s) {  // to the BLE client (if any) and USB serial
  Serial.println(s);
  if (connected) { tx->setValue(s + "\n"); tx->notify(); }
}

// ---------------------------------------------------------------- stepping (timer ISR)
hw_timer_t *stepTimer = nullptr;
volatile long remaining = 0;     // microsteps left in the current move
volatile int curStepPin = -1, curDir = 1;
volatile long *curPos = nullptr;
volatile bool stepHigh = false, moveDone = false;
volatile long advPos = 0, rotPos = 0;
char curAxis = 0;
bool drvOn = false;

void ARDUINO_ISR_ATTR onStepTimer() {
  if (remaining <= 0) return;
  stepHigh = !stepHigh;
  gpio_set_level((gpio_num_t)curStepPin, stepHigh ? 1 : 0);
  if (!stepHigh) {                 // one full pulse done
    *curPos += curDir;
    if (--remaining == 0) moveDone = true;
  }
}

void stopTimer() {
  timerStop(stepTimer);
  if (curStepPin >= 0) gpio_set_level((gpio_num_t)curStepPin, 0);
  stepHigh = false;
}

void drivers(bool on) {
  digitalWrite(PIN_DRV_EN, on ? LOW : HIGH);
  if (on && !drvOn) delay(5);
  drvOn = on;
  reply(on ? "en on" : "en off");
}

void startMove(char axis, double amount) {
  if (remaining > 0) { reply("err busy, s stops"); return; }
  if (!drvOn) { reply("err send e first"); return; }
  bool adv = axis == 'a';
  double cap = adv ? ADV_MAX_MM : ROT_MAX_DEG;
  if (fabs(amount) > cap) { amount = amount > 0 ? cap : -cap; reply(adv ? "cap 10mm" : "cap 90deg"); }
  if (!adv && fabs(rotPos / ROT_STEPS_PER_DEG + amount) > ROT_WIND_LIMIT_DEG) { reply("err wind limit"); return; }

  long n = lround(amount * (adv ? ADV_STEPS_PER_MM : ROT_STEPS_PER_DEG));
  if (n == 0) return;
  double sps = adv ? ADV_SPEED_MM_S * ADV_STEPS_PER_MM : ROT_SPEED_DEG_S * ROT_STEPS_PER_DEG;
  bool inv = adv ? ADV_INVERT : ROT_INVERT;

  digitalWrite(adv ? PIN_ADV_DIR : PIN_ROT_DIR, ((n > 0) != inv) ? HIGH : LOW);
  delayMicroseconds(5);
  curAxis = axis;
  curStepPin = adv ? PIN_ADV_STEP : PIN_ROT_STEP;
  curPos = adv ? &advPos : &rotPos;
  curDir = n > 0 ? 1 : -1;
  stepHigh = false;
  moveDone = false;
  remaining = labs(n);

  timerWrite(stepTimer, 0);
  timerAlarm(stepTimer, (uint64_t)(500000.0 / sps), true, 0);  // toggles at 2x the step rate
  timerStart(stepTimer);
  reply(String("go ") + axis + " " + (amount >= 0 ? "+" : "") + String(amount, adv ? 2 : 1) + (adv ? "mm" : "deg"));
}

String posText(char axis) {
  bool adv = axis == 'a';
  double v = adv ? advPos / ADV_STEPS_PER_MM : rotPos / ROT_STEPS_PER_DEG;
  return String(axis) + " " + (v >= 0 ? "+" : "") + String(v, adv ? 2 : 1) + (adv ? "mm" : "deg");
}

void stopMove() {
  bool was = remaining > 0;
  noInterrupts(); remaining = 0; interrupts();
  stopTimer();
  if (was) reply("stop " + posText(curAxis));
  else reply("idle");
}

void handle(String cmd) {
  cmd.trim();
  char c0 = cmd.length() ? cmd[0] : 0;
  if (cmd == "e") drivers(true);
  else if (cmd == "o") { if (remaining > 0) stopMove(); drivers(false); }
  else if (cmd == "s") stopMove();
  else if ((c0 == 'a' || c0 == 'r') && cmd.length() > 1) startMove(c0, cmd.substring(1).toFloat());
  else reply("err ? e o a r s");
}

// ---------------------------------------------------------------- setup / loop
void setup() {
  pinMode(PIN_DRV_EN, OUTPUT); digitalWrite(PIN_DRV_EN, HIGH);  // drivers off at boot
  for (int p : {PIN_ADV_STEP, PIN_ADV_DIR, PIN_ROT_STEP, PIN_ROT_DIR}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }

  Serial.begin(115200);

  stepTimer = timerBegin(1000000);  // 1 MHz tick
  timerAttachInterrupt(stepTimer, &onStepTimer);
  timerStop(stepTimer);

  BLEDevice::init(BLE_NAME);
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
  Serial.printf("BLE advertising as \"%s\". Commands: e o a<mm> r<deg> s\n", BLE_NAME);
}

void loop() {
  if (connected && !wasConnected) {
    wasConnected = true;
    counter = 0;
    nextSend = millis() + 500;
    Serial.println("client connected");
  }
  if (!connected && wasConnected) {
    wasConnected = false;
    Serial.println("client disconnected, advertising again");
    delay(300);
    BLEDevice::startAdvertising();
  }

  if (moveDone) { moveDone = false; stopTimer(); reply("done " + posText(curAxis)); }
  if (cmdPending) { cmdPending = false; handle(cmdText); }
  if (Serial.available()) handle(Serial.readStringUntil('\n'));

  if (connected) {
    if (pongPending) { pongPending = false; tx->setValue(pongText); tx->notify(); }
    uint32_t now = millis();
    if ((int32_t)(now - nextSend) >= 0) {
      nextSend += SEND_PERIOD_MS;
      tx->setValue(String(counter++) + "," + String(now) + "\n");
      tx->notify();
    }
  }
  delay(1);
}
