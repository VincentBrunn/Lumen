// pm_config: pins, kinematics, hard limits and the device configuration.
// Hardware-free: compiles for the ESP32-S3 and for the Mac (native tests).
//
// Sources: docs/bench/wiring-pinmap.md (sheet E-1 rev B) for pins and
// mechanics, docs/bench/firmware-safety.md ("Firmware safety") for limits.
#pragma once

#include <ArduinoJson.h>
#include <stddef.h>
#include <stdint.h>
#include <string>

namespace pm {

constexpr const char* FW_VERSION = "0.1.0";
constexpr int PROTO_VERSION = 1;
constexpr int CONFIG_VERSION = 1;

// ---------------------------------------------------------------- pins
namespace pins {
constexpr uint8_t ADV_STEP = 4;
constexpr uint8_t ADV_DIR = 5;
constexpr uint8_t DRV_EN = 6;    // one line for both A4988s, active low
constexpr uint8_t ROT_STEP = 7;
constexpr uint8_t ROT_DIR = 15;
constexpr uint8_t SERVO_PWM = 16;
constexpr uint8_t ROT_HOME = 18;
constexpr uint8_t I2C_SDA = 8;
constexpr uint8_t I2C_SCL = 9;
constexpr uint8_t HX_DOUT = 12;
constexpr uint8_t HX_SCK = 13;
constexpr uint8_t ADV_HOME = 14;
// On-board RGB LED: GPIO48 on DevKitC-1 v1.0, GPIO38 on v1.1. The board
// revision is unknown, so "identify" drives both (neither is used otherwise).
constexpr uint8_t LED_A = 48;
constexpr uint8_t LED_B = 38;
constexpr uint8_t AS5600_ADDR = 0x36;
}  // namespace pins

enum class PinDir : uint8_t { Out, In, Bidir };

struct PinInfo {
  uint8_t gpio;
  const char* net;
  PinDir dir;
  bool pulsable;  // may be toggled at 1 Hz in debug mode
};

constexpr size_t ASSIGNED_PIN_COUNT = 12;
// The 12 assigned GPIOs, in wiring-table order. Debug mode shows these and
// nothing else. Never the strapping (0, 3, 45, 46), USB (19, 20), UART0
// (43, 44) or PSRAM (35-37) pins.
extern const PinInfo ASSIGNED_PINS[ASSIGNED_PIN_COUNT];
const PinInfo* findPin(int gpio);
const char* pinDirName(PinDir d);

// ---------------------------------------------------------- kinematics
namespace kin {
// NEMA 17 (200 steps/rev) at 1/16 microstep, T8 lead screw with 8 mm lead.
constexpr double ADV_STEPS_PER_MM = 400.0;
// 3200 microsteps/rev through the 4:1 printed gear = 12800 per shaft rev.
constexpr double ROT_STEPS_PER_DEG = 12800.0 / 360.0;
// MG90S: about 10 us of pulse per degree of horn (est., not measured).
constexpr double SERVO_US_PER_DEG = 10.0;
constexpr double AS5600_DEG_PER_COUNT = 360.0 / 4096.0;
}  // namespace kin

// --------------------------------------------------------- hard limits
namespace lim {
// Bench moves are small and slow by construction.
constexpr double ADV_MAX_MM_PER_CMD = 10.0;
constexpr double ADV_MAX_SPEED_MM_S = 5.0;
constexpr double ADV_DEFAULT_SPEED_MM_S = 2.0;
constexpr double ADV_ACCEL_MM_S2 = 20.0;

constexpr double ROT_MAX_DEG_PER_CMD = 45.0;
constexpr double ROT_MAX_SPEED_DEG_S = 30.0;
constexpr double ROT_DEFAULT_SPEED_DEG_S = 15.0;
constexpr double ROT_ACCEL_DEG_S2 = 120.0;
// No slip ring: the net rotation since power-up (or bench.zero) may not
// leave this window, so repeated jogs cannot wind the cable up.
constexpr double ROT_WIND_LIMIT_DEG = 370.0;

constexpr double SERVO_MAX_DEG_PER_CMD = 5.0;
constexpr uint16_t SERVO_HARD_MIN_US = 600;
constexpr uint16_t SERVO_HARD_MAX_US = 2400;
constexpr uint16_t SERVO_MIN_SPAN_US = 50;       // minUs + span <= maxUs
constexpr double SERVO_SLEW_US_PER_S = 300.0;    // about 30 deg/s
constexpr uint16_t SERVO_DEFAULT_START_US = 1500;

constexpr uint32_t HEARTBEAT_MS = 2000;      // host silent this long: stop
constexpr uint32_t IDLE_RELEASE_MS = 30000;  // energised but idle: release
constexpr uint32_t ENABLE_SETTLE_MS = 5;     // EN low to first step

constexpr uint32_t WATCH_MIN_HZ = 1;
constexpr uint32_t WATCH_MAX_HZ = 20;
constexpr uint32_t WATCH_DEFAULT_HZ = 10;

constexpr uint32_t HX_TIMEOUT_MS = 500;      // no sample this long: error
constexpr uint32_t DEPTH_POLL_MS = 20;       // AS5600 poll period when healthy
constexpr uint32_t DEPTH_RETRY_MS = 500;     // poll period while it fails
constexpr uint16_t I2C_TIMEOUT_MS = 10;      // per I2C transaction
constexpr uint32_t TARE_SAMPLES = 16;
constexpr uint32_t TARE_TIMEOUT_MS = 1500;
constexpr uint32_t PULSE_HALF_PERIOD_MS = 500;  // 1 Hz
constexpr uint32_t PULSE_MAX_MS = 60000;
constexpr uint32_t HOME_DEBOUNCE_MS = 5;
constexpr size_t MAX_LINE_BYTES = 512;             // longest accepted command line
}  // namespace lim

// ------------------------------------------------------ device config
// Everything the bench tester can change without a reflash. Stored on the
// ESP32 (NVS) as JSON. All flags default to "wired as drawn".
struct Config {
  // invert.*: true means "this part is reversed; flip it in software".
  bool invEnable = false;   // DRV_EN active level (default: low = energised)
  bool invAdvDir = false;   // advance motor direction
  bool invRotDir = false;   // rotation motor direction
  bool invServo = false;    // servo direction (mirror about 1500 us)
  bool invAdvHome = false;  // advance home switch (default: HIGH = pressed)
  bool invRotHome = false;  // rotation home sensor (default: HIGH = vane in slot)
  bool invForce = false;    // load cell sign (default: counts rise when pushed)
  bool invDepth = false;    // encoder sign (default: counts rise as tip goes out)
  // servo.*: physical pulse widths, microseconds.
  uint16_t servoMinUs = lim::SERVO_HARD_MIN_US;
  uint16_t servoMaxUs = lim::SERVO_HARD_MAX_US;
  uint16_t servoStartUs = lim::SERVO_DEFAULT_START_US;
  bool servoInSet = false;   // the "tip back in" limit was found on the bench
  bool servoOutSet = false;  // the "tip out" limit was found on the bench

  bool operator==(const Config& o) const;
  bool operator!=(const Config& o) const { return !(*this == o); }
};

enum class CfgErr : uint8_t { Ok, UnknownKey, BadType, OutOfRange };

constexpr size_t CONFIG_KEY_COUNT = 13;
extern const char* const CONFIG_KEYS[CONFIG_KEY_COUNT];

// Set one value by dotted key ("invert.advDir", "servo.minUs", ...).
CfgErr configSet(Config& cfg, const char* key, JsonVariantConst value);
// {"v":1,"invert":{...},"servo":{...}}
void configToJson(const Config& cfg, JsonObject out);
// Tolerant load: unknown keys are ignored, bad values keep their default.
// Returns false if `in` is not an object at all.
bool configFromJson(Config& cfg, JsonVariantConst in);
std::string configSerialize(const Config& cfg);
// Returns defaults when the text is missing or broken.
Config configDeserialize(const std::string& text, bool* ok = nullptr);

// Where the config is kept between power cycles (NVS on the ESP32).
class ConfigStore {
 public:
  virtual ~ConfigStore() {}
  virtual bool load(std::string& out) = 0;        // false: nothing stored
  virtual bool save(const std::string& text) = 0;
  virtual bool clear() = 0;
};

// In-memory store for tests.
class MemoryStore : public ConfigStore {
 public:
  bool load(std::string& out) override {
    if (!has) return false;
    out = text;
    return true;
  }
  bool save(const std::string& t) override {
    if (failSave) return false;
    text = t;
    has = true;
    return true;
  }
  bool clear() override {
    has = false;
    text.clear();
    return true;
  }
  bool has = false;
  bool failSave = false;
  std::string text;
};

// ------------------------------------------------------- pure helpers
// Servo: logical microseconds grow as the tip goes out. The physical pulse
// is the mirror about 1500 us when invert.servo is set.
uint16_t servoLogicalToPhys(const Config& cfg, uint16_t logicalUs);
uint16_t servoPhysToLogical(const Config& cfg, uint16_t physUs);
uint16_t servoLogicalMin(const Config& cfg);  // the "tip back in" limit
uint16_t servoLogicalMax(const Config& cfg);  // the "tip out" limit
uint16_t servoClampLogical(const Config& cfg, int32_t logicalUs);
uint16_t servoClampHard(int32_t us);

// Shortest signed step between two 12-bit encoder readings (-2048..2047).
int32_t unwrap12(uint16_t prev, uint16_t cur);

int32_t advMmToSteps(double mm);
double advStepsToMm(int32_t steps);
int32_t rotDegToSteps(double deg);
double rotStepsToDeg(int32_t steps);

}  // namespace pm
