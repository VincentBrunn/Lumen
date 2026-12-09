// Esp32Hal: the raw side of the HAL on the ESP32-S3-DevKitC-1.
// NOT PROVEN ON HARDWARE (written 2026-11-23/24 with no board on USB).
//
// Libraries (project rule 1): FastAccelStepper (hardware step pulses from
// MCPWM/PCNT), Rob Tillaart's AS5600 and HX711, the Arduino-ESP32 core for
// LEDC (servo), Wire, Preferences (NVS) and the RGB LED.
#pragma once

#if defined(ARDUINO_ARCH_ESP32)

#include <AS5600.h>
#include <Arduino.h>
#include <FastAccelStepper.h>
#include <HX711.h>
#include <Preferences.h>
#include <Wire.h>

#include "pm_hal.h"

namespace pm {

class Esp32Hal : public Hal {
 public:
  explicit Esp32Hal(const Config& cfg) : Hal(cfg), as5600_(&Wire) {}

  // Call once, after the config has been loaded (the EN polarity is in it).
  // Leaves the board safe: drivers off, servo pin low with no pulses.
  void begin();

  uint32_t nowMs() override { return millis(); }
  bool stepperOk(Axis a) const { return stepper_[(int)a] != nullptr; }

 protected:
  void rawEnablePin(bool high) override;
  bool rawAxisMove(Axis a, int32_t steps, uint32_t stepsPerSec,
                   uint32_t accel) override;
  void rawAxisStop(Axis a) override;
  bool rawAxisMoving(Axis a) override;
  int32_t rawAxisPosition(Axis a) override;
  void rawAxisSetPosition(Axis a, int32_t pos) override;
  void rawServoAttach() override;
  void rawServoWriteUs(uint16_t physUs) override;
  void rawServoDetach() override;
  bool rawForceReady() override;
  int32_t rawForceRead() override;
  DepthRaw rawDepthRead() override;
  I2cProbe rawI2cProbe(uint8_t addr) override;
  void rawLed(bool on) override;
  bool rawPinLevel(uint8_t gpio) override;
  const char* rawResetReason() override;
  bool rawPulseBegin(uint8_t gpio) override;
  void rawPulseWrite(uint8_t gpio, bool high) override;
  void rawPulseEnd(uint8_t gpio) override;

 private:
  FastAccelStepperEngine engine_;
  FastAccelStepper* stepper_[AXIS_COUNT] = {nullptr, nullptr};
  AS5600 as5600_;
  HX711 hx_;
  bool ledcOn_ = false;
  bool pulseSavedLevel_ = false;
  uint8_t depthSlowCount_ = 0;
  uint8_t magnet_ = 0;
  uint8_t agc_ = 0;
};

// Config storage in NVS (namespace "pm", key "cfg", JSON text).
class NvsStore : public ConfigStore {
 public:
  bool load(std::string& out) override;
  bool save(const std::string& text) override;
  bool clear() override;
};

}  // namespace pm

#endif  // ARDUINO_ARCH_ESP32
