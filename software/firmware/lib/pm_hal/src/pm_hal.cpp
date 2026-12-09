#include "pm_hal.h"

#include <math.h>

namespace pm {

// ------------------------------------------------------------ drivers
void Hal::driversEnable(bool on) {
  if (pulsePin_ == pins::DRV_EN) on = false;  // the pin is being traced
  if (!on) {
    // Releasing the drivers always stops step generation first, so a later
    // enable can never resume an old move.
    rawAxisStop(Axis::Adv);
    rawAxisStop(Axis::Rot);
  }
  driversOn_ = on;
  if (pulsePin_ != pins::DRV_EN) rawEnablePin(enablePinLevel(on));
}

// ----------------------------------------------------------- steppers
uint32_t Hal::axisMaxStepsPerSec(Axis a) {
  double v = a == Axis::Adv ? lim::ADV_MAX_SPEED_MM_S * kin::ADV_STEPS_PER_MM
                            : lim::ROT_MAX_SPEED_DEG_S * kin::ROT_STEPS_PER_DEG;
  return (uint32_t)ceil(v);
}

bool Hal::axisMove(Axis a, int32_t logicalSteps, uint32_t stepsPerSec,
                   uint32_t accel) {
  if (!driversOn_) return false;
  if (pulsePin_ >= 0) return false;
  if (logicalSteps == 0) return true;
  if (stepsPerSec == 0 || stepsPerSec > axisMaxStepsPerSec(a)) return false;
  if (accel == 0) return false;
  const bool inv = a == Axis::Adv ? cfg_.invAdvDir : cfg_.invRotDir;
  return rawAxisMove(a, inv ? -logicalSteps : logicalSteps, stepsPerSec, accel);
}

void Hal::axisStop(Axis a) { rawAxisStop(a); }

bool Hal::axisMoving(Axis a) { return rawAxisMoving(a); }

int32_t Hal::axisPosition(Axis a) {
  const bool inv = a == Axis::Adv ? cfg_.invAdvDir : cfg_.invRotDir;
  int32_t p = rawAxisPosition(a);
  return inv ? -p : p;
}

void Hal::axisZero(Axis a) { rawAxisSetPosition(a, 0); }

// -------------------------------------------------------------- servo
uint16_t Hal::servoWrite(int32_t logicalUs) {
  const uint16_t l = servoClampLogical(cfg_, logicalUs);
  const uint16_t p = servoClampHard(servoLogicalToPhys(cfg_, l));
  if (!servoOn_) {
    rawServoAttach();
    servoOn_ = true;
  }
  servoPhysUs_ = p;
  rawServoWriteUs(p);
  return l;
}

void Hal::servoRelease() {
  if (servoOn_) rawServoDetach();
  servoOn_ = false;
}

// -------------------------------------------------------------- force
void Hal::forceRead() { forceRaw_ = rawForceRead(); }

// -------------------------------------------------------------- depth
DepthRaw Hal::depthPoll() {
  DepthRaw r = rawDepthRead();
  if (r.status != DepthStatus::Ok) {
    depthHavePrev_ = false;  // never unwrap across a gap
    return r;
  }
  r.raw &= 0x0FFF;
  if (depthHavePrev_) depthAcc_ += unwrap12(depthPrev_, r.raw);
  depthPrev_ = r.raw;
  depthHavePrev_ = true;
  return r;
}

// -------------------------------------------------------------- pulse
bool Hal::pulseBegin(uint8_t gpio) {
  if (pulsePin_ >= 0) return false;
  const PinInfo* info = findPin(gpio);
  if (!info || !info->pulsable) return false;
  if (driversOn_) return false;  // never toggle STEP/DIR/EN on live drivers
  if (rawAxisMoving(Axis::Adv) || rawAxisMoving(Axis::Rot)) return false;
  if (!rawPulseBegin(gpio)) return false;
  pulsePin_ = gpio;
  // Start from the resting level (for EN that is "drivers off").
  rawPulseWrite(gpio, gpio == pins::DRV_EN ? enablePinLevel(false) : false);
  return true;
}

void Hal::pulseWrite(bool high) {
  if (pulsePin_ < 0) return;
  rawPulseWrite((uint8_t)pulsePin_, high);
}

void Hal::pulseEnd() {
  if (pulsePin_ < 0) return;
  const uint8_t gpio = (uint8_t)pulsePin_;
  if (gpio == pins::DRV_EN) {
    // Put the EN line straight back to "drivers off" for the current
    // polarity (low would energise the motors on the default wiring).
    driversOn_ = false;
    rawPulseWrite(gpio, enablePinLevel(false));
  } else {
    rawPulseWrite(gpio, false);
  }
  rawPulseEnd(gpio);
  pulsePin_ = -1;
  if (gpio == pins::DRV_EN) rawEnablePin(enablePinLevel(false));
}

}  // namespace pm
