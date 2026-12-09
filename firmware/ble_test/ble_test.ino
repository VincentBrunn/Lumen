// ME 571 palpation mapper: BLE link test (no motors, no sensors), 2026-12-05.
// Board: ESP32-S3-DevKitC-1, Arduino core esp32 3.2.0, built-in BLE library.
//
// Advertises as "PalpMapper" with the Nordic UART Service (the de-facto BLE serial port).
// Once a client subscribes it sends one line 20x a second:   <count>,<esp millis>\n
// It answers "p,<x>" with "p,<x>" straight back, so the page can time the round trip.
// USB serial (115200) only logs connect / disconnect; it is not needed for the test.

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"  // client writes here
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"  // we notify here

const char *BLE_NAME = "PalpMapper";
const uint32_t SEND_PERIOD_MS = 50;  // 20 Hz

const int PIN_DRV_EN = 6, PIN_ADV_STEP = 4, PIN_ADV_DIR = 5, PIN_ROT_STEP = 7, PIN_ROT_DIR = 15;

BLEServer *server = nullptr;
BLECharacteristic *tx = nullptr;
volatile bool connected = false;
bool wasConnected = false;
uint32_t counter = 0, nextSend = 0;

// Replies are queued here by the BLE callback and sent from loop()
volatile bool pongPending = false;
String pongText;

class ServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { connected = true; }
  void onDisconnect(BLEServer *) override { connected = false; }
};

class RxCb : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String v = c->getValue();
    v.trim();
    if (v.startsWith("p,")) { pongText = v + "\n"; pongPending = true; }
  }
};

void sendLine(const String &s) {
  tx->setValue(s);   // keep lines under 20 bytes (default BLE packet size)
  tx->notify();
}

void setup() {
  // Motor drivers off, step lines quiet, in case the driver board is powered
  pinMode(PIN_DRV_EN, OUTPUT); digitalWrite(PIN_DRV_EN, HIGH);
  for (int p : {PIN_ADV_STEP, PIN_ADV_DIR, PIN_ROT_STEP, PIN_ROT_DIR}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }

  Serial.begin(115200);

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
  Serial.printf("BLE advertising as \"%s\"\n", BLE_NAME);
}

void loop() {
  if (connected && !wasConnected) {
    wasConnected = true;
    counter = 0;
    nextSend = millis() + 500;  // let the client subscribe first
    Serial.println("client connected");
  }
  if (!connected && wasConnected) {
    wasConnected = false;
    Serial.println("client disconnected, advertising again");
    delay(300);
    BLEDevice::startAdvertising();
  }
  if (!connected) { delay(10); return; }

  if (pongPending) { pongPending = false; sendLine(pongText); }

  uint32_t now = millis();
  if ((int32_t)(now - nextSend) >= 0) {
    nextSend += SEND_PERIOD_MS;
    sendLine(String(counter++) + "," + String(now) + "\n");
  }
  delay(1);
}
