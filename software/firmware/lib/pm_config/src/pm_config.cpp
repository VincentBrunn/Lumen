#include "pm_config.h"

#include <math.h>
#include <string.h>

namespace pm {

const PinInfo ASSIGNED_PINS[ASSIGNED_PIN_COUNT] = {
    {pins::ADV_STEP, "ADV_STEP", PinDir::Out, true},
    {pins::ADV_DIR, "ADV_DIR", PinDir::Out, true},
    {pins::DRV_EN, "DRV_EN", PinDir::Out, true},
    {pins::ROT_STEP, "ROT_STEP", PinDir::Out, true},
    {pins::ROT_DIR, "ROT_DIR", PinDir::Out, true},
    // Not pulsable: a 500 ms high pulse would drive the servo to an end stop.
    {pins::SERVO_PWM, "SERVO_PWM", PinDir::Out, false},
    {pins::ROT_HOME, "ROT_HOME", PinDir::In, false},
    // Not pulsable: the bus is shared with the AS5600.
    {pins::I2C_SDA, "I2C_SDA", PinDir::Bidir, false},
    {pins::I2C_SCL, "I2C_SCL", PinDir::Bidir, false},
    {pins::HX_DOUT, "HX_DOUT", PinDir::In, false},
    {pins::HX_SCK, "HX_SCK", PinDir::Out, true},
    {pins::ADV_HOME, "ADV_HOME", PinDir::In, false},
};

const PinInfo* findPin(int gpio) {
  for (size_t i = 0; i < ASSIGNED_PIN_COUNT; i++) {
    if (ASSIGNED_PINS[i].gpio == gpio) return &ASSIGNED_PINS[i];
  }
  return nullptr;
}

const char* pinDirName(PinDir d) {
  switch (d) {
    case PinDir::Out:
      return "out";
    case PinDir::In:
      return "in";
    default:
      return "bidir";
  }
}

bool Config::operator==(const Config& o) const {
  return invEnable == o.invEnable && invAdvDir == o.invAdvDir &&
         invRotDir == o.invRotDir && invServo == o.invServo &&
         invAdvHome == o.invAdvHome && invRotHome == o.invRotHome &&
         invForce == o.invForce && invDepth == o.invDepth &&
         servoMinUs == o.servoMinUs && servoMaxUs == o.servoMaxUs &&
         servoStartUs == o.servoStartUs && servoInSet == o.servoInSet &&
         servoOutSet == o.servoOutSet;
}

const char* const CONFIG_KEYS[CONFIG_KEY_COUNT] = {
    "invert.enable", "invert.advDir",  "invert.rotDir",  "invert.servo",
    "invert.advHome", "invert.rotHome", "invert.force",   "invert.depth",
    "servo.minUs",   "servo.maxUs",    "servo.startUs",  "servo.inSet",
    "servo.outSet",
};

namespace {

bool* boolField(Config& c, const char* key) {
  if (!strcmp(key, "invert.enable")) return &c.invEnable;
  if (!strcmp(key, "invert.advDir")) return &c.invAdvDir;
  if (!strcmp(key, "invert.rotDir")) return &c.invRotDir;
  if (!strcmp(key, "invert.servo")) return &c.invServo;
  if (!strcmp(key, "invert.advHome")) return &c.invAdvHome;
  if (!strcmp(key, "invert.rotHome")) return &c.invRotHome;
  if (!strcmp(key, "invert.force")) return &c.invForce;
  if (!strcmp(key, "invert.depth")) return &c.invDepth;
  if (!strcmp(key, "servo.inSet")) return &c.servoInSet;
  if (!strcmp(key, "servo.outSet")) return &c.servoOutSet;
  return nullptr;
}

bool isWholeNumber(JsonVariantConst v, long& out) {
  if (v.is<long>()) {
    out = v.as<long>();
    return true;
  }
  if (v.is<double>()) {
    double d = v.as<double>();
    if (d == floor(d) && fabs(d) < 1e9) {
      out = (long)d;
      return true;
    }
  }
  return false;
}

}  // namespace

CfgErr configSet(Config& cfg, const char* key, JsonVariantConst value) {
  if (!key) return CfgErr::UnknownKey;
  if (bool* b = boolField(cfg, key)) {
    if (!value.is<bool>()) return CfgErr::BadType;
    *b = value.as<bool>();
    return CfgErr::Ok;
  }
  const bool isMin = !strcmp(key, "servo.minUs");
  const bool isMax = !strcmp(key, "servo.maxUs");
  const bool isStart = !strcmp(key, "servo.startUs");
  if (!isMin && !isMax && !isStart) return CfgErr::UnknownKey;
  if (value.is<bool>()) return CfgErr::BadType;
  long us = 0;
  if (!isWholeNumber(value, us)) return CfgErr::BadType;
  if (us < lim::SERVO_HARD_MIN_US || us > lim::SERVO_HARD_MAX_US) {
    return CfgErr::OutOfRange;
  }
  if (isMin) {
    if (us + lim::SERVO_MIN_SPAN_US > cfg.servoMaxUs) return CfgErr::OutOfRange;
    cfg.servoMinUs = (uint16_t)us;
  } else if (isMax) {
    if (cfg.servoMinUs + lim::SERVO_MIN_SPAN_US > us) return CfgErr::OutOfRange;
    cfg.servoMaxUs = (uint16_t)us;
  } else {
    cfg.servoStartUs = (uint16_t)us;
  }
  return CfgErr::Ok;
}

void configToJson(const Config& cfg, JsonObject out) {
  out["v"] = CONFIG_VERSION;
  JsonObject inv = out["invert"].to<JsonObject>();
  inv["enable"] = cfg.invEnable;
  inv["advDir"] = cfg.invAdvDir;
  inv["rotDir"] = cfg.invRotDir;
  inv["servo"] = cfg.invServo;
  inv["advHome"] = cfg.invAdvHome;
  inv["rotHome"] = cfg.invRotHome;
  inv["force"] = cfg.invForce;
  inv["depth"] = cfg.invDepth;
  JsonObject sv = out["servo"].to<JsonObject>();
  sv["minUs"] = cfg.servoMinUs;
  sv["maxUs"] = cfg.servoMaxUs;
  sv["startUs"] = cfg.servoStartUs;
  sv["inSet"] = cfg.servoInSet;
  sv["outSet"] = cfg.servoOutSet;
}

bool configFromJson(Config& cfg, JsonVariantConst in) {
  if (!in.is<JsonObjectConst>()) return false;
  // Servo limits depend on each other (min + span <= max), so load them into
  // a fresh default pair first: max, then min, then start.
  static const char* const order[CONFIG_KEY_COUNT] = {
      "invert.enable", "invert.advDir",  "invert.rotDir", "invert.servo",
      "invert.advHome", "invert.rotHome", "invert.force",  "invert.depth",
      "servo.maxUs",   "servo.minUs",    "servo.startUs", "servo.inSet",
      "servo.outSet",
  };
  Config fresh;
  for (size_t i = 0; i < CONFIG_KEY_COUNT; i++) {
    const char* key = order[i];
    const char* dot = strchr(key, '.');
    std::string group(key, (size_t)(dot - key));
    JsonVariantConst v = in[group.c_str()][dot + 1];
    if (v.isNull()) continue;
    configSet(fresh, key, v);  // a bad value simply keeps the default
  }
  cfg = fresh;
  return true;
}

std::string configSerialize(const Config& cfg) {
  JsonDocument doc;
  configToJson(cfg, doc.to<JsonObject>());
  char buf[512];
  size_t n = serializeJson(doc, buf, sizeof(buf));
  return std::string(buf, n);
}

Config configDeserialize(const std::string& text, bool* ok) {
  Config cfg;
  JsonDocument doc;
  bool good = false;
  if (!text.empty() && deserializeJson(doc, text.c_str(), text.size()) ==
                           DeserializationError::Ok) {
    good = configFromJson(cfg, doc.as<JsonVariantConst>());
  }
  if (ok) *ok = good;
  return good ? cfg : Config();
}

// ------------------------------------------------------------- servo
uint16_t servoClampHard(int32_t us) {
  if (us < lim::SERVO_HARD_MIN_US) return lim::SERVO_HARD_MIN_US;
  if (us > lim::SERVO_HARD_MAX_US) return lim::SERVO_HARD_MAX_US;
  return (uint16_t)us;
}

// The hard envelope 600..2400 is symmetric about 1500, so the mirror maps
// it onto itself.
static uint16_t mirror(uint16_t us) { return (uint16_t)(3000 - (int32_t)us); }

uint16_t servoLogicalToPhys(const Config& cfg, uint16_t logicalUs) {
  uint16_t l = servoClampHard(logicalUs);
  return cfg.invServo ? mirror(l) : l;
}

uint16_t servoPhysToLogical(const Config& cfg, uint16_t physUs) {
  uint16_t p = servoClampHard(physUs);
  return cfg.invServo ? mirror(p) : p;
}

uint16_t servoLogicalMin(const Config& cfg) {
  return cfg.invServo ? mirror(servoClampHard(cfg.servoMaxUs))
                      : servoClampHard(cfg.servoMinUs);
}

uint16_t servoLogicalMax(const Config& cfg) {
  return cfg.invServo ? mirror(servoClampHard(cfg.servoMinUs))
                      : servoClampHard(cfg.servoMaxUs);
}

uint16_t servoClampLogical(const Config& cfg, int32_t logicalUs) {
  int32_t lo = servoLogicalMin(cfg);
  int32_t hi = servoLogicalMax(cfg);
  if (lo > hi) {  // corrupt limits: fall back to the middle of the envelope
    lo = hi = 1500;
  }
  if (logicalUs < lo) logicalUs = lo;
  if (logicalUs > hi) logicalUs = hi;
  return servoClampHard(logicalUs);
}

// ----------------------------------------------------------- encoder
int32_t unwrap12(uint16_t prev, uint16_t cur) {
  int32_t d = (int32_t)(cur & 0x0FFF) - (int32_t)(prev & 0x0FFF);
  if (d > 2047) d -= 4096;
  if (d < -2048) d += 4096;
  return d;
}

// -------------------------------------------------------- kinematics
int32_t advMmToSteps(double mm) { return (int32_t)lround(mm * kin::ADV_STEPS_PER_MM); }
double advStepsToMm(int32_t steps) { return steps / kin::ADV_STEPS_PER_MM; }
int32_t rotDegToSteps(double deg) { return (int32_t)lround(deg * kin::ROT_STEPS_PER_DEG); }
double rotStepsToDeg(int32_t steps) { return steps / kin::ROT_STEPS_PER_DEG; }

}  // namespace pm
