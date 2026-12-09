#if defined(ARDUINO_ARCH_ESP32)

#include "esp32_hal.h"

#include <driver/gpio.h>
#include <esp_system.h>

namespace pm {

namespace {
constexpr uint8_t SERVO_BITS = 14;             // LEDC resolution at 50 Hz
constexpr uint32_t SERVO_PERIOD_US = 20000;
constexpr uint8_t LED_LEVEL = 24;              // of 255: visible, not blinding
constexpr uint32_t I2C_HZ = 100000;            // long cable to the head

inline void pinLevelNow(uint8_t gpio, bool high) {
  gpio_set_level((gpio_num_t)gpio, high ? 1 : 0);
}
}  // namespace

void Esp32Hal::begin() {
  // 1. Driver enable line, before anything else. The level is latched first
  //    and the pin is made an output second, so the line never passes
  //    through "energised". Rev C has no R4: the A4988 carriers' own 100 k
  //    pull-downs hold EN low (energised) from power-up until this write.
  pinLevelNow(pins::DRV_EN, enablePinLevel(false));
  pinMode(pins::DRV_EN, OUTPUT);
  pinLevelNow(pins::DRV_EN, enablePinLevel(false));

  // 2. Servo signal: a steady low, which a hobby servo treats as "no
  //    command". PWM is attached only by the first servo command.
  pinLevelNow(pins::SERVO_PWM, false);
  pinMode(pins::SERVO_PWM, OUTPUT);
  pinLevelNow(pins::SERVO_PWM, false);

  // 3. Home inputs. Rev C has no external pull-up or filter cap on S1: the
  //    internal pull-up is the only one, so an unplugged connector still
  //    reads HIGH ("pressed", fail-safe); tickHome() debounces the count.
  //    S2's module drives its line; the internal pull-up only decides what
  //    an unplugged connector reads (HIGH, steady) instead of noise.
  pinMode(pins::ADV_HOME, INPUT_PULLUP);
  pinMode(pins::ROT_HOME, INPUT_PULLUP);

  // 4. Steppers. The library owns STEP and DIR. It is never given the EN
  //    pin: that stays with this HAL so "stop" and "release" are one write.
  engine_.init();
  const uint8_t stepPins[AXIS_COUNT] = {pins::ADV_STEP, pins::ROT_STEP};
  const uint8_t dirPins[AXIS_COUNT] = {pins::ADV_DIR, pins::ROT_DIR};
  for (int i = 0; i < AXIS_COUNT; i++) {
    stepper_[i] = engine_.stepperConnectToPin(stepPins[i], DRIVER_MCPWM_PCNT);
    if (!stepper_[i]) continue;
    stepper_[i]->setDirectionPin(dirPins[i], true);
    stepper_[i]->setAutoEnable(false);
  }

  // 5. I2C with a short timeout, so a missing or stuck AS5600 costs at most
  //    lim::I2C_TIMEOUT_MS per transaction.
  Wire.begin(pins::I2C_SDA, pins::I2C_SCL, I2C_HZ);
  Wire.setTimeOut(lim::I2C_TIMEOUT_MS);
  as5600_.begin();  // software direction; one address probe, bounded

  // 6. HX711: doReset=false, because the library's reset() does a blocking
  //    read (up to 500 ms) and this boot must not wait on a missing chip.
  //    fastProcessor=true stretches the clock pulses for a 240 MHz core.
  hx_.begin(pins::HX_DOUT, pins::HX_SCK, true, false);

  rawLed(false);
}

// ------------------------------------------------------------ drivers
void Esp32Hal::rawEnablePin(bool high) { pinLevelNow(pins::DRV_EN, high); }

// ----------------------------------------------------------- steppers
bool Esp32Hal::rawAxisMove(Axis a, int32_t steps, uint32_t stepsPerSec,
                           uint32_t accel) {
  FastAccelStepper* s = stepper_[(int)a];
  if (!s) return false;
  if (s->setSpeedInHz(stepsPerSec) != 0) return false;
  if (s->setAcceleration((int32_t)accel) != 0) return false;
  return moveIsOk(s->move(steps));
}

void Esp32Hal::rawAxisStop(Axis a) {
  FastAccelStepper* s = stepper_[(int)a];
  if (!s) return;
  // No further step is issued. The few steps still queued are dropped, so
  // the count can be off by a handful: fine for the bench, and a scan
  // re-homes after any stop.
  if (s->isRunning()) s->forceStopAndNewPosition(s->getCurrentPosition());
}

bool Esp32Hal::rawAxisMoving(Axis a) {
  FastAccelStepper* s = stepper_[(int)a];
  return s && s->isRunning();
}

int32_t Esp32Hal::rawAxisPosition(Axis a) {
  FastAccelStepper* s = stepper_[(int)a];
  return s ? s->getCurrentPosition() : 0;
}

void Esp32Hal::rawAxisSetPosition(Axis a, int32_t pos) {
  FastAccelStepper* s = stepper_[(int)a];
  if (s && !s->isRunning()) s->setCurrentPosition(pos);
}

// -------------------------------------------------------------- servo
void Esp32Hal::rawServoAttach() {
  if (ledcOn_) return;
  ledcOn_ = ledcAttach(pins::SERVO_PWM, 50, SERVO_BITS);
}

void Esp32Hal::rawServoWriteUs(uint16_t physUs) {
  if (!ledcOn_) return;
  // Last line of defence: the pulse can never leave 600..2400 us.
  const uint32_t us = servoClampHard(physUs);
  const uint32_t duty = (us * (1UL << SERVO_BITS) + SERVO_PERIOD_US / 2) / SERVO_PERIOD_US;
  ledcWrite(pins::SERVO_PWM, duty);
}

void Esp32Hal::rawServoDetach() {
  if (ledcOn_) ledcDetach(pins::SERVO_PWM);
  ledcOn_ = false;
  pinMode(pins::SERVO_PWM, OUTPUT);
  pinLevelNow(pins::SERVO_PWM, false);
}

// -------------------------------------------------------------- force
bool Esp32Hal::rawForceReady() { return hx_.is_ready(); }

int32_t Esp32Hal::rawForceRead() {
  // Called only when is_ready() was true, so the library's wait loop exits
  // at once; the 2 ms timeout is a second guard.
  return (int32_t)hx_.read(2);
}

// -------------------------------------------------------------- depth
I2cProbe Esp32Hal::rawI2cProbe(uint8_t addr) {
  Wire.beginTransmission(addr);
  const uint8_t e = Wire.endTransmission();
  if (e == 0) return I2cProbe::Ack;
  if (e == 2 || e == 3) return I2cProbe::Nack;
  return I2cProbe::BusError;  // 4 = other, 5 = timeout
}

DepthRaw Esp32Hal::rawDepthRead() {
  DepthRaw r;
  const uint16_t raw = as5600_.rawAngle();
  bool ok = as5600_.lastError() == AS5600_OK;
  if (ok && depthSlowCount_ == 0) {
    // Magnet status and AGC change slowly: read them every 5th poll.
    magnet_ = as5600_.readStatus();
    ok = as5600_.lastError() == AS5600_OK;
    if (ok) {
      agc_ = as5600_.readAGC();
      ok = as5600_.lastError() == AS5600_OK;
    }
  }
  if (!ok) {
    depthSlowCount_ = 0;
    r.status = rawI2cProbe(pins::AS5600_ADDR) == I2cProbe::Nack
                   ? DepthStatus::Missing
                   : DepthStatus::BusError;
    return r;
  }
  depthSlowCount_ = (uint8_t)((depthSlowCount_ + 1) % 5);
  r.status = DepthStatus::Ok;
  r.raw = raw & 0x0FFF;
  r.magnet = magnet_;
  r.agc = agc_;
  return r;
}

// -------------------------------------------------------------- board
void Esp32Hal::rawLed(bool on) {
  const uint8_t v = on ? LED_LEVEL : 0;
  rgbLedWrite(pins::LED_A, v, v, v);
  rgbLedWrite(pins::LED_B, v, v, v);
}

bool Esp32Hal::rawPinLevel(uint8_t gpio) {
  return gpio_get_level((gpio_num_t)gpio) != 0;
}

const char* Esp32Hal::rawResetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:
      return "poweron";
    case ESP_RST_EXT:
      return "external";
    case ESP_RST_SW:
      return "software";
    case ESP_RST_PANIC:
      return "panic";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:
      return "watchdog";
    case ESP_RST_DEEPSLEEP:
      return "deepsleep";
    case ESP_RST_BROWNOUT:
      return "brownout";
    case ESP_RST_USB:
      return "usb";
    case ESP_RST_JTAG:
      return "jtag";
    default:
      return "unknown";
  }
}

// -------------------------------------------------------------- pulse
bool Esp32Hal::rawPulseBegin(uint8_t gpio) {
  // The stepper library toggles DIR relative to the level it finds, so the
  // level is remembered here and put back in rawPulseEnd().
  pulseSavedLevel_ = rawPinLevel(gpio);
  if (gpio == pins::ADV_STEP && stepper_[0]) stepper_[0]->detachFromPin();
  if (gpio == pins::ROT_STEP && stepper_[1]) stepper_[1]->detachFromPin();
  return true;
}

void Esp32Hal::rawPulseWrite(uint8_t gpio, bool high) { pinLevelNow(gpio, high); }

void Esp32Hal::rawPulseEnd(uint8_t gpio) {
  if (gpio == pins::ADV_DIR || gpio == pins::ROT_DIR) {
    pinLevelNow(gpio, pulseSavedLevel_);
  }
  if (gpio == pins::ADV_STEP && stepper_[0]) stepper_[0]->reAttachToPin();
  if (gpio == pins::ROT_STEP && stepper_[1]) stepper_[1]->reAttachToPin();
}

// ---------------------------------------------------------------- NVS
bool NvsStore::load(std::string& out) {
  Preferences prefs;
  if (!prefs.begin("pm", true)) return false;
  bool found = false;
  if (prefs.isKey("cfg")) {
    String s = prefs.getString("cfg", "");
    out.assign(s.c_str(), s.length());
    found = s.length() > 0;
  }
  prefs.end();
  return found;
}

bool NvsStore::save(const std::string& text) {
  Preferences prefs;
  if (!prefs.begin("pm", false)) return false;
  const size_t n = prefs.putString("cfg", text.c_str());
  prefs.end();
  return n == text.size();
}

bool NvsStore::clear() {
  Preferences prefs;
  if (!prefs.begin("pm", false)) return false;
  bool ok = true;
  if (prefs.isKey("cfg")) ok = prefs.remove("cfg");
  prefs.end();
  return ok;
}

}  // namespace pm

#endif  // ARDUINO_ARCH_ESP32
