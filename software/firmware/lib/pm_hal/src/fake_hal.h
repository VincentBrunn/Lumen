// FakeHal: a pretend board for the native tests. It implements only the raw
// virtuals, so the polarity logic under test is the real Hal base class.
//
// "Bench default state" (also what the TypeScript SimBoard models, see
// docs/bench/protocol.md): every part present and healthy, both home inputs
// low (not pressed / no vane), HX711 delivering 80 samples/s of a steady
// value, AS5600 present with the magnet detected, clock at 0.
#pragma once

#include <string>
#include <vector>

#include "pm_hal.h"

namespace pm {

class FakeHal : public Hal {
 public:
  explicit FakeHal(const Config& cfg) : Hal(cfg) {
    for (auto& l : levels) l = false;
    levels[pins::DRV_EN] = true;  // pulled up by R4 until the firmware drives it
  }

  // ---- clock ----
  uint32_t nowMs() override { return now; }
  // Advance time and the simulated steppers / HX711.
  void advance(uint32_t ms);

  // ---- raw state the tests look at ----
  uint32_t now = 0;
  bool levels[64];           // raw pin levels by GPIO
  bool enPinHigh = true;     // last level written to DRV_EN
  int enWrites = 0;

  struct Stepper {
    double pos = 0;          // raw steps (fractional while moving)
    int32_t target = 0;
    uint32_t sps = 0;
    bool moving = false;
    int32_t lastMoveSteps = 0;  // raw steps of the last accepted move
    uint32_t lastAccel = 0;
    int moves = 0;
    int stops = 0;
  };
  Stepper stepper[AXIS_COUNT];
  bool stepperFault[AXIS_COUNT] = {false, false};  // driver refuses to move

  bool servoAttachedRaw = false;
  uint16_t servoUs = 0;      // last physical pulse written
  int servoAttaches = 0;
  int servoDetaches = 0;
  std::vector<uint16_t> servoWrites;

  // HX711
  bool hxReady = true;       // false: DOUT never goes low
  int32_t hxValue = 84000;   // raw counts returned by the next read
  uint32_t hxPeriodMs = 13;  // about 80 samples/s (12.5 ms, rounded up)
  int hxReads = 0;

  // AS5600 / I2C
  bool as5600Present = true;
  bool i2cStuck = false;     // bus held low: every transaction times out
  uint16_t asRaw = 1000;
  uint8_t asMagnet = AS5600_MD;
  uint8_t asAgc = 128;
  std::vector<uint8_t> extraI2c;  // other addresses that ACK
  int i2cProbes = 0;
  int depthReads = 0;

  bool led = false;
  int ledWrites = 0;
  std::string reset = "poweron";

  int pulseBegins = 0;
  int pulseEnds = 0;
  std::vector<std::pair<uint8_t, bool>> pulseWrites;

 protected:
  void rawEnablePin(bool high) override {
    enPinHigh = high;
    levels[pins::DRV_EN] = high;
    enWrites++;
  }
  bool rawAxisMove(Axis a, int32_t steps, uint32_t sps, uint32_t accel) override;
  void rawAxisStop(Axis a) override;
  bool rawAxisMoving(Axis a) override { return stepper[(int)a].moving; }
  int32_t rawAxisPosition(Axis a) override;
  void rawAxisSetPosition(Axis a, int32_t pos) override;
  void rawServoAttach() override {
    servoAttachedRaw = true;
    servoAttaches++;
  }
  void rawServoWriteUs(uint16_t us) override {
    servoUs = us;
    servoWrites.push_back(us);
  }
  void rawServoDetach() override {
    servoAttachedRaw = false;
    servoDetaches++;
  }
  bool rawForceReady() override;
  int32_t rawForceRead() override;
  DepthRaw rawDepthRead() override;
  I2cProbe rawI2cProbe(uint8_t addr) override;
  void rawLed(bool on) override {
    led = on;
    ledWrites++;
  }
  bool rawPinLevel(uint8_t gpio) override { return gpio < 64 && levels[gpio]; }
  const char* rawResetReason() override { return reset.c_str(); }
  bool rawPulseBegin(uint8_t) override {
    pulseBegins++;
    return true;
  }
  void rawPulseWrite(uint8_t gpio, bool high) override {
    if (gpio < 64) levels[gpio] = high;
    pulseWrites.push_back({gpio, high});
  }
  void rawPulseEnd(uint8_t) override { pulseEnds++; }

 private:
  uint32_t hxNextMs_ = 0;
};

}  // namespace pm
