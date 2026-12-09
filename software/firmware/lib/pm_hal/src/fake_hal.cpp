#include "fake_hal.h"

#include <math.h>

namespace pm {

void FakeHal::advance(uint32_t ms) {
  now += ms;
  for (int i = 0; i < AXIS_COUNT; i++) {
    Stepper& s = stepper[i];
    if (!s.moving) continue;
    // Constant speed, no ramp: good enough for logic tests.
    const double step = (double)s.sps * ms / 1000.0;
    const double left = s.target - s.pos;
    if (fabs(left) <= step) {
      s.pos = s.target;
      s.moving = false;
    } else {
      s.pos += left > 0 ? step : -step;
    }
  }
}

bool FakeHal::rawAxisMove(Axis a, int32_t steps, uint32_t sps, uint32_t accel) {
  Stepper& s = stepper[(int)a];
  if (stepperFault[(int)a]) return false;
  s.target = (int32_t)lround(s.pos) + steps;
  s.sps = sps;
  s.lastAccel = accel;
  s.lastMoveSteps = steps;
  s.moving = steps != 0;
  s.moves++;
  return true;
}

void FakeHal::rawAxisStop(Axis a) {
  Stepper& s = stepper[(int)a];
  if (s.moving) s.stops++;
  s.pos = round(s.pos);
  s.target = (int32_t)s.pos;
  s.moving = false;
}

int32_t FakeHal::rawAxisPosition(Axis a) {
  return (int32_t)lround(stepper[(int)a].pos);
}

void FakeHal::rawAxisSetPosition(Axis a, int32_t pos) {
  Stepper& s = stepper[(int)a];
  s.pos = pos;
  s.target = pos;
  s.moving = false;
}

bool FakeHal::rawForceReady() {
  if (!hxReady) return false;
  return now >= hxNextMs_;
}

int32_t FakeHal::rawForceRead() {
  hxReads++;
  hxNextMs_ = now + hxPeriodMs;
  return hxValue;
}

DepthRaw FakeHal::rawDepthRead() {
  depthReads++;
  DepthRaw r;
  if (i2cStuck) {
    r.status = DepthStatus::BusError;
    return r;
  }
  if (!as5600Present) {
    r.status = DepthStatus::Missing;
    return r;
  }
  r.status = DepthStatus::Ok;
  r.raw = asRaw & 0x0FFF;
  r.magnet = asMagnet;
  r.agc = asAgc;
  return r;
}

I2cProbe FakeHal::rawI2cProbe(uint8_t addr) {
  i2cProbes++;
  if (i2cStuck) return I2cProbe::BusError;
  if (addr == pins::AS5600_ADDR && as5600Present) return I2cProbe::Ack;
  for (uint8_t a : extraI2c) {
    if (a == addr) return I2cProbe::Ack;
  }
  return I2cProbe::Nack;
}

}  // namespace pm
