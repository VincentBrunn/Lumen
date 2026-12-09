// pm_hal: the only layer that knows about polarity.
//
// Everything above this file speaks in machine terms: "toward phantom",
// "theta plus", "tip out", "home pressed", "force rises when pushed". The
// public methods of Hal translate those into pin levels and step signs using
// the invert.* flags in Config, then call the raw virtuals. The raw virtuals
// are implemented twice: Esp32Hal (the board) and FakeHal (native tests).
//
// Because the translation lives in this base class, the native tests exercise
// exactly the code that runs on the board.
#pragma once

#include <stdint.h>

#include "pm_config.h"

namespace pm {

enum class Axis : uint8_t { Adv = 0, Rot = 1 };
constexpr int AXIS_COUNT = 2;

enum class I2cProbe : uint8_t { Ack, Nack, BusError };

enum class DepthStatus : uint8_t { Ok, Missing, BusError };

// AS5600 STATUS register bits.
constexpr uint8_t AS5600_MH = 0x08;  // magnet too strong
constexpr uint8_t AS5600_ML = 0x10;  // magnet too weak
constexpr uint8_t AS5600_MD = 0x20;  // magnet detected

struct DepthRaw {
  DepthStatus status = DepthStatus::Missing;
  uint16_t raw = 0;        // 0..4095
  uint8_t magnet = 0;      // AS5600 STATUS register
  uint8_t agc = 0;
};

class Hal {
 public:
  explicit Hal(const Config& cfg) : cfg_(cfg) {}
  virtual ~Hal() {}

  virtual uint32_t nowMs() = 0;

  // ---- drivers (one EN line for both A4988s) ----
  // Default wiring: EN low = energised. invert.enable flips that.
  void driversEnable(bool on);
  bool driversEnabled() const { return driversOn_; }

  // ---- steppers ----
  // logicalSteps > 0: Adv = toward phantom, Rot = theta plus.
  // Returns false (and does nothing) if the drivers are off, the speed is
  // above the hard cap, or the driver refuses.
  bool axisMove(Axis a, int32_t logicalSteps, uint32_t stepsPerSec,
                uint32_t accelStepsPerSec2);
  void axisStop(Axis a);  // immediate, no deceleration
  bool axisMoving(Axis a);
  int32_t axisPosition(Axis a);  // logical steps since boot / zero
  void axisZero(Axis a);
  static uint32_t axisMaxStepsPerSec(Axis a);

  // ---- home inputs ----
  bool advHomeRaw() { return rawPinLevel(pins::ADV_HOME); }
  bool rotHomeRaw() { return rawPinLevel(pins::ROT_HOME); }
  // Default wiring: HIGH = pressed (also HIGH when the wire is broken).
  bool advHomePressed() { return advHomeRaw() != cfg_.invAdvHome; }
  // Default: HIGH = vane in the slot.
  bool rotHomeActive() { return rotHomeRaw() != cfg_.invRotHome; }

  // ---- servo ----
  // Logical microseconds grow as the tip goes out. The value is clamped to
  // the configured limits and the hard 600..2400 envelope; the value that
  // was really applied is returned. The first call attaches the PWM.
  uint16_t servoWrite(int32_t logicalUs);
  void servoRelease();  // stop sending pulses
  bool servoAttached() const { return servoOn_; }
  uint16_t servoPhysUs() const { return servoPhysUs_; }  // last pulse written

  // ---- load cell ----
  bool forceReady() { return rawForceReady(); }
  // Call only when forceReady(). Updates forceRaw()/forceCounts().
  void forceRead();
  int32_t forceRaw() const { return forceRaw_; }  // as read from the HX711
  // Sign-corrected: rises when the tip is pushed.
  int32_t forceCounts() const { return cfg_.invForce ? -forceRaw_ : forceRaw_; }
  int32_t forceSign() const { return cfg_.invForce ? -1 : 1; }

  // ---- depth encoder ----
  // One bounded I2C read. Accumulates the unwrapped count.
  DepthRaw depthPoll();
  // Sign-corrected cumulative counts: rise as the tip goes out.
  int32_t depthCounts() const { return cfg_.invDepth ? -depthAcc_ : depthAcc_; }
  void depthZero() { depthAcc_ = 0; }

  // ---- board ----
  I2cProbe i2cProbe(uint8_t addr) { return rawI2cProbe(addr); }
  void ledSet(bool on) { rawLed(on); }
  bool pinLevel(uint8_t gpio) { return rawPinLevel(gpio); }
  const char* resetReason() { return rawResetReason(); }

  // ---- debug pulse (raw on purpose: this traces a wire) ----
  // Takes the pin away from its normal function until pulseEnd().
  bool pulseBegin(uint8_t gpio);
  void pulseWrite(bool high);
  void pulseEnd();
  int pulsePin() const { return pulsePin_; }  // -1 when idle

 protected:
  // Pin level for the EN line.
  virtual void rawEnablePin(bool high) = 0;
  // Raw steps: positive raises the DIR pin.
  virtual bool rawAxisMove(Axis a, int32_t steps, uint32_t stepsPerSec,
                           uint32_t accel) = 0;
  virtual void rawAxisStop(Axis a) = 0;
  virtual bool rawAxisMoving(Axis a) = 0;
  virtual int32_t rawAxisPosition(Axis a) = 0;
  virtual void rawAxisSetPosition(Axis a, int32_t pos) = 0;
  virtual void rawServoAttach() = 0;
  virtual void rawServoWriteUs(uint16_t physUs) = 0;
  virtual void rawServoDetach() = 0;
  virtual bool rawForceReady() = 0;
  virtual int32_t rawForceRead() = 0;
  virtual DepthRaw rawDepthRead() = 0;
  virtual I2cProbe rawI2cProbe(uint8_t addr) = 0;
  virtual void rawLed(bool on) = 0;
  virtual bool rawPinLevel(uint8_t gpio) = 0;
  virtual const char* rawResetReason() = 0;
  virtual bool rawPulseBegin(uint8_t gpio) = 0;
  virtual void rawPulseWrite(uint8_t gpio, bool high) = 0;
  virtual void rawPulseEnd(uint8_t gpio) = 0;

  // Level that means "drivers off" for the current config.
  bool enablePinLevel(bool on) const { return on == cfg_.invEnable; }

  const Config& cfg_;

 private:
  bool driversOn_ = false;
  bool servoOn_ = false;
  uint16_t servoPhysUs_ = lim::SERVO_DEFAULT_START_US;
  int32_t forceRaw_ = 0;
  int32_t depthAcc_ = 0;
  bool depthHavePrev_ = false;
  uint16_t depthPrev_ = 0;
  int pulsePin_ = -1;
};

}  // namespace pm
