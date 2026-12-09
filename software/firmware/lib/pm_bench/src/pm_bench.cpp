#include "pm_bench.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

namespace pm {

namespace {

double r3(double v) { return round(v * 1000.0) / 1000.0; }

// A JSON number (not a bool). Whole or fractional.
bool getNumber(JsonObjectConst o, const char* key, double& out) {
  JsonVariantConst v = o[key];
  if (v.isNull() || v.is<bool>() || !v.is<double>()) return false;
  out = v.as<double>();
  return isfinite(out);
}

bool getBool(JsonObjectConst o, const char* key, bool& out) {
  JsonVariantConst v = o[key];
  if (!v.is<bool>()) return false;
  out = v.as<bool>();
  return true;
}

const char* getString(JsonObjectConst o, const char* key) {
  JsonVariantConst v = o[key];
  return v.is<const char*>() ? v.as<const char*>() : nullptr;
}

}  // namespace

Bench::Bench(Hal& hal, Proto& proto, Config& cfg, ConfigStore& store)
    : hal_(hal), proto_(proto), cfg_(cfg), store_(store), savedCfg_(cfg) {
  memset(force_.win, 0, sizeof(force_.win));
  memset(scan_.found, 0, sizeof(scan_.found));
  registerCommands();
}

Config Bench::loadConfig(ConfigStore& store) {
  std::string text;
  if (!store.load(text)) return Config();
  return configDeserialize(text);
}

void Bench::registerCommands() {
  proto_.on("hello", [this](const Cmd& c) { cmdHello(c); }, true);
  proto_.on("ping", [this](const Cmd& c) { proto_.ack(c); });
  proto_.on(
      "stop",
      [this](const Cmd& c) {
        stopAll("stop");
        proto_.ack(c);
      },
      true);
  proto_.on("cfg.get", [this](const Cmd& c) { cmdCfgGet(c); });
  proto_.on("cfg.set", [this](const Cmd& c) { cmdCfgSet(c); });
  proto_.on("cfg.save", [this](const Cmd& c) { cmdCfgSave(c); });
  proto_.on("cfg.reset", [this](const Cmd& c) { cmdCfgReset(c); });
  proto_.on("bench.read", [this](const Cmd& c) { cmdRead(c); });
  proto_.on("bench.watch", [this](const Cmd& c) { cmdWatch(c); });
  proto_.on("bench.identify", [this](const Cmd& c) { cmdIdentify(c); });
  proto_.on("bench.i2c.scan", [this](const Cmd& c) { cmdI2cScan(c); });
  proto_.on("bench.enable", [this](const Cmd& c) { cmdEnable(c); });
  proto_.on("bench.adv", [this](const Cmd& c) { cmdAxis(c, Axis::Adv); });
  proto_.on("bench.rot", [this](const Cmd& c) { cmdAxis(c, Axis::Rot); });
  proto_.on("bench.servo.attach", [this](const Cmd& c) { cmdServoAttach(c); });
  proto_.on("bench.servo", [this](const Cmd& c) { cmdServo(c); });
  proto_.on("bench.servo.mark", [this](const Cmd& c) { cmdServoMark(c); });
  proto_.on("bench.servo.clear", [this](const Cmd& c) { cmdServoClear(c); });
  proto_.on("bench.servo.release", [this](const Cmd& c) { cmdServoRelease(c); });
  proto_.on("bench.tare", [this](const Cmd& c) { cmdTare(c); });
  proto_.on("bench.zero", [this](const Cmd& c) { cmdZero(c); });
  proto_.on("bench.debug", [this](const Cmd& c) { cmdDebug(c); });
  proto_.on("bench.pins", [this](const Cmd& c) { cmdPins(c); });
  proto_.on("bench.pulse", [this](const Cmd& c) { cmdPulse(c); });
}

// ------------------------------------------------------------- boot
void Bench::begin() {
  const uint32_t now = hal_.nowMs();
  bootMs_ = now;
  lastActiveMs_ = now;
  savedCfg_ = cfg_;  // main loaded cfg_ from the store just before this
  // Safe state, stated again even though the HAL booted into it: drivers
  // off for the stored polarity. The servo is not touched: it gets no
  // pulses until bench.servo.attach.
  hal_.driversEnable(false);
  resetHome();
  force_.lastSampleMs = now;
  force_.spsWindowMs = now;

  JsonDocument doc;
  doc["ev"] = "boot";
  doc["fw"] = FW_VERSION;
  doc["proto"] = PROTO_VERSION;
  doc["mode"] = "bench";
  doc["reset"] = hal_.resetReason();
  proto_.emit(doc);
}

bool Bench::anyMotion() const {
  return move_[0].active || move_[1].active || servo_.slewing;
}

bool Bench::energised() const {
  return hal_.driversEnabled() || hal_.servoAttached() || anyMotion() ||
         pulse_.active;
}

// ------------------------------------------------------------- stop
void Bench::emitMoveEnd(const char* ev, const char* reason, Axis a, Move& m) {
  JsonDocument doc;
  doc["ev"] = ev;
  if (m.hasId) {
    doc["id"] = m.id;
  } else {
    doc["id"] = nullptr;
  }
  if (reason) doc["reason"] = reason;
  doc["what"] = axisName(a);
  const int32_t moved = m.started ? hal_.axisPosition(a) - m.startPos : 0;
  doc["moved"] =
      r3(a == Axis::Adv ? advStepsToMm(moved) : rotStepsToDeg(moved));
  m.active = false;
  m.started = false;
  proto_.emit(doc);
}

void Bench::endPulse(const char* reason) {
  if (!pulse_.active) return;
  const int gpio = hal_.pulsePin();
  hal_.pulseEnd();
  pulse_.active = false;
  JsonDocument doc;
  doc["ev"] = strcmp(reason, "off") == 0 || strcmp(reason, "timeout") == 0
                  ? "done"
                  : "stopped";
  if (pulse_.hasId) {
    doc["id"] = pulse_.id;
  } else {
    doc["id"] = nullptr;
  }
  doc["reason"] = reason;
  doc["what"] = "pulse";
  doc["gpio"] = gpio;
  proto_.emit(doc);
}

void Bench::stopAll(const char* reason) {
  const bool wasEnergised = hal_.driversEnabled() || hal_.servoAttached();

  // 1. Steppers: stop step generation, then cut the drivers.
  for (int i = 0; i < AXIS_COUNT; i++) {
    const Axis a = (Axis)i;
    hal_.axisStop(a);
    if (move_[i].active) emitMoveEnd("stopped", reason, a, move_[i]);
  }
  endPulse(reason);
  hal_.driversEnable(false);

  // 2. Servo: freeze where it is and stop sending pulses.
  if (servo_.slewing) {
    servo_.slewing = false;
    servo_.tgt = servo_.cur;
    JsonDocument doc;
    doc["ev"] = "stopped";
    if (servo_.hasId) {
      doc["id"] = servo_.id;
    } else {
      doc["id"] = nullptr;
    }
    doc["reason"] = reason;
    doc["what"] = "servo";
    doc["us"] = hal_.servoPhysUs();
    proto_.emit(doc);
  }
  hal_.servoRelease();

  if (wasEnergised && strcmp(reason, "stop") != 0) {
    JsonDocument doc;
    doc["ev"] = "released";
    doc["reason"] = reason;
    proto_.emit(doc);
  }
}

// ------------------------------------------------------------- tick
void Bench::tick() {
  const uint32_t now = hal_.nowMs();
  tickHeartbeat(now);
  tickMoves(now);
  tickServo(now);
  tickPulse(now);
  tickForce(now);
  tickDepth(now);
  tickHome(advHome_, hal_.advHomePressed(), now);
  tickHome(rotHome_, hal_.rotHomeActive(), now);
  tickScan();
  tickIdentify(now);
  tickIdle(now);
  tickWatch(now);
}

void Bench::tickHeartbeat(uint32_t now) {
  if (!proto_.everHeard()) return;  // nothing can be energised before a command
  const uint32_t silent = now - proto_.lastHeardMs();
  if (silent <= lim::HEARTBEAT_MS) {
    heartbeatTripped_ = false;
    return;
  }
  if (heartbeatTripped_) return;
  heartbeatTripped_ = true;
  if (energised()) stopAll("heartbeat");
  watchOn_ = false;
  debugOn_ = false;
}

void Bench::tickMoves(uint32_t now) {
  for (int i = 0; i < AXIS_COUNT; i++) {
    const Axis a = (Axis)i;
    Move& m = move_[i];
    if (!m.active) continue;
    touch(now);

    if (a == Axis::Adv && hal_.advHomePressed()) {
      // Toward home with the switch pressed: never. Toward the phantom: stop
      // if the switch has become pressed during the move, because the motor
      // direction may not be verified yet and "toward" could really be
      // running into the home end.
      if (m.steps < 0 || !m.homeAtStart) {
        if (m.started) hal_.axisStop(a);
        emitMoveEnd("stopped", "home", a, m);
        continue;
      }
    }

    if (!m.started) {
      if ((int32_t)(now - m.startAtMs) < 0) continue;  // EN settle time
      m.startPos = hal_.axisPosition(a);
      if (!hal_.axisMove(a, m.steps, m.sps, m.accel)) {
        JsonDocument doc;
        doc["ev"] = "error";
        if (m.hasId) {
          doc["id"] = m.id;
        } else {
          doc["id"] = nullptr;
        }
        doc["code"] = "stepper_fault";
        doc["msg"] = "the step generator refused the move";
        doc["what"] = axisName(a);
        m.active = false;
        proto_.emit(doc);
        continue;
      }
      m.started = true;
      m.startAtMs = now;
      continue;
    }
    // Give the step generator a moment to report "running" before a
    // not-running reading is taken as "finished".
    if (now - m.startAtMs < 20) continue;
    if (!hal_.axisMoving(a)) emitMoveEnd("done", nullptr, a, m);
  }
}

void Bench::tickServo(uint32_t now) {
  if (!servo_.slewing) return;
  touch(now);
  const uint32_t dt = now - servo_.lastMs;
  if (dt == 0) return;
  servo_.lastMs = now;
  const double step = lim::SERVO_SLEW_US_PER_S * dt / 1000.0;
  const double diff = servo_.tgt - servo_.cur;
  if (fabs(diff) <= step) {
    servo_.cur = servo_.tgt;
  } else {
    servo_.cur += diff > 0 ? step : -step;
  }
  const int32_t w = (int32_t)lround(servo_.cur);
  if (w != servo_.lastWritten) {
    hal_.servoWrite(w);
    servo_.lastWritten = w;
  }
  if (servo_.cur == servo_.tgt) {
    servo_.slewing = false;
    JsonDocument doc;
    doc["ev"] = "done";
    if (servo_.hasId) {
      doc["id"] = servo_.id;
    } else {
      doc["id"] = nullptr;
    }
    doc["what"] = "servo";
    doc["us"] = hal_.servoPhysUs();
    proto_.emit(doc);
  }
}

void Bench::tickPulse(uint32_t now) {
  if (!pulse_.active) return;
  touch(now);
  if (now - pulse_.startMs >= lim::PULSE_MAX_MS) {
    endPulse("timeout");
    return;
  }
  if ((int32_t)(now - pulse_.nextToggleMs) >= 0) {
    pulse_.level = !pulse_.level;
    hal_.pulseWrite(pulse_.level);
    pulse_.nextToggleMs += lim::PULSE_HALF_PERIOD_MS;
  }
}

int32_t Bench::forceNoise() const {
  if (force_.winN == 0) return 0;
  int32_t lo = force_.win[0], hi = force_.win[0];
  for (uint8_t i = 1; i < force_.winN; i++) {
    if (force_.win[i] < lo) lo = force_.win[i];
    if (force_.win[i] > hi) hi = force_.win[i];
  }
  return hi - lo;
}

void Bench::tickForce(uint32_t now) {
  if (pulse_.active && hal_.pulsePin() == pins::HX_SCK) {
    // The clock line is being traced: the HX711 is asleep on purpose.
    force_.ok = false;
    force_.lastSampleMs = now;
    return;
  }
  if (now - force_.spsWindowMs >= 1000) {
    force_.sps = force_.spsCount;
    force_.spsCount = 0;
    force_.spsWindowMs = now;
  }
  // One read per pass at most, and only when the chip says data is ready,
  // so this can never wait on a missing HX711.
  if (hal_.forceReady()) {
    hal_.forceRead();
    const int32_t raw = hal_.forceRaw();
    force_.lastSampleMs = now;
    force_.spsCount++;
    force_.win[force_.winI] = raw;
    force_.winI = (uint8_t)((force_.winI + 1) % 16);
    if (force_.winN < 16) force_.winN++;
    if (!force_.ok) {
      force_.ok = true;
      if (force_.errorReported) {
        force_.errorReported = false;
        JsonDocument doc;
        doc["ev"] = "recovered";
        doc["part"] = "force";
        proto_.emit(doc);
      }
    }
    if (force_.tareActive) {
      force_.tareSum += raw;
      force_.tareN++;
      if (force_.tareN >= lim::TARE_SAMPLES) {
        force_.tareRaw = (int32_t)(force_.tareSum / (int64_t)force_.tareN);
        force_.tareActive = false;
        JsonDocument doc;
        doc["ev"] = "tare";
        if (force_.tareHasId) {
          doc["id"] = force_.tareId;
        } else {
          doc["id"] = nullptr;
        }
        doc["offset"] = force_.tareRaw;
        doc["n"] = force_.tareN;
        proto_.emit(doc);
      }
    }
  } else if (now - force_.lastSampleMs > lim::HX_TIMEOUT_MS) {
    force_.ok = false;
    force_.sps = 0;
    force_.winN = 0;
    force_.winI = 0;
    if (!force_.errorReported) {
      force_.errorReported = true;
      JsonDocument doc;
      doc["ev"] = "error";
      doc["part"] = "force";
      doc["code"] = "hx711_not_ready";
      doc["msg"] = "HX711 gave no sample for 500 ms (DOUT never went low)";
      proto_.emit(doc);
    }
  }
  if (force_.tareActive && (int32_t)(now - force_.tareDeadlineMs) >= 0) {
    force_.tareActive = false;
    JsonDocument doc;
    doc["ev"] = "error";
    if (force_.tareHasId) {
      doc["id"] = force_.tareId;
    } else {
      doc["id"] = nullptr;
    }
    doc["part"] = "force";
    doc["code"] = "tare_timeout";
    doc["msg"] = "tare did not get 16 samples in time";
    proto_.emit(doc);
  }
}

void Bench::tickDepth(uint32_t now) {
  if (scan_.active) return;  // one I2C user at a time
  if ((int32_t)(now - depth_.nextPollMs) < 0) return;
  depth_.last = hal_.depthPoll();
  depth_.polled = true;
  const DepthStatus st = depth_.last.status;
  // While it fails, poll slowly: each failed read can cost one I2C timeout.
  depth_.nextPollMs =
      now + (st == DepthStatus::Ok ? lim::DEPTH_POLL_MS : lim::DEPTH_RETRY_MS);
  if (st == depth_.reported) return;
  depth_.reported = st;
  JsonDocument doc;
  doc["part"] = "depth";
  if (st == DepthStatus::Ok) {
    doc["ev"] = "recovered";
  } else if (st == DepthStatus::Missing) {
    doc["ev"] = "error";
    doc["code"] = "as5600_missing";
    doc["msg"] = "no answer from the AS5600 at I2C address 0x36";
  } else {
    doc["ev"] = "error";
    doc["code"] = "i2c_bus";
    doc["msg"] = "I2C bus error or timeout (SDA or SCL stuck?)";
  }
  proto_.emit(doc);
}

void Bench::tickHome(Home& h, bool state, uint32_t now) {
  if (state != h.candidate) {
    h.candidate = state;
    h.candidateSinceMs = now;
    return;
  }
  if (state != h.stable && now - h.candidateSinceMs >= lim::HOME_DEBOUNCE_MS) {
    h.stable = state;
    if (state) h.count++;
  }
}

void Bench::resetHome() {
  const uint32_t now = hal_.nowMs();
  advHome_.stable = advHome_.candidate = hal_.advHomePressed();
  advHome_.candidateSinceMs = now;
  rotHome_.stable = rotHome_.candidate = hal_.rotHomeActive();
  rotHome_.candidateSinceMs = now;
}

void Bench::tickScan() {
  if (!scan_.active) return;
  bool finished = false;
  // A few addresses per pass keeps the loop responsive even when every
  // probe has to time out.
  for (int n = 0; n < 4 && !finished; n++) {
    const I2cProbe r = hal_.i2cProbe(scan_.next);
    if (r == I2cProbe::Ack) {
      if (scan_.nFound < sizeof(scan_.found)) scan_.found[scan_.nFound++] = scan_.next;
    } else if (r == I2cProbe::BusError) {
      if (++scan_.busErrors >= 2) finished = true;
    }
    if (scan_.next >= 0x77) {
      finished = true;
    } else {
      scan_.next++;
    }
  }
  if (!finished) return;
  scan_.active = false;
  JsonDocument doc;
  doc["ev"] = "i2c";
  if (scan_.hasId) {
    doc["id"] = scan_.id;
  } else {
    doc["id"] = nullptr;
  }
  doc["bus"] = scan_.busErrors >= 2 ? "stuck" : "ok";
  JsonArray found = doc["found"].to<JsonArray>();
  for (uint8_t i = 0; i < scan_.nFound; i++) found.add(scan_.found[i]);
  proto_.emit(doc);
}

void Bench::tickIdentify(uint32_t now) {
  if (!ident_.active) return;
  const uint32_t phase = (now - ident_.startMs) / 300;
  if (phase >= 10) {  // five blinks, 3 s
    if (ident_.led) hal_.ledSet(false);
    ident_.led = false;
    ident_.active = false;
    JsonDocument doc;
    doc["ev"] = "done";
    if (ident_.hasId) {
      doc["id"] = ident_.id;
    } else {
      doc["id"] = nullptr;
    }
    doc["what"] = "identify";
    proto_.emit(doc);
    return;
  }
  const bool want = (phase % 2) == 0;
  if (want != ident_.led) {
    hal_.ledSet(want);
    ident_.led = want;
  }
}

void Bench::tickIdle(uint32_t now) {
  if (anyMotion() || pulse_.active) return;
  if (!hal_.driversEnabled() && !hal_.servoAttached()) return;
  if (now - lastActiveMs_ < lim::IDLE_RELEASE_MS) return;
  hal_.driversEnable(false);
  hal_.servoRelease();
  JsonDocument doc;
  doc["ev"] = "released";
  doc["reason"] = "idle";
  proto_.emit(doc);
}

void Bench::tickWatch(uint32_t now) {
  if (!watchOn_) return;
  if ((int32_t)(now - watchNextMs_) < 0) return;
  watchNextMs_ += watchPeriodMs_;
  if ((int32_t)(now - watchNextMs_) >= 0) watchNextMs_ = now + watchPeriodMs_;
  JsonDocument doc;
  fillIo(doc, now);
  proto_.emit(doc, true);  // droppable: never blocks, never delays an ack
}

// ---------------------------------------------------------- reports
const char* Bench::magnetName(const DepthRaw& d) {
  if (d.magnet & AS5600_MH) return "strong";
  if (d.magnet & AS5600_ML) return "weak";
  if (d.magnet & AS5600_MD) return "ok";
  return "none";
}

void Bench::fillPins(JsonObject out) {
  for (size_t i = 0; i < ASSIGNED_PIN_COUNT; i++) {
    char key[4];
    snprintf(key, sizeof(key), "%u", (unsigned)ASSIGNED_PINS[i].gpio);
    out[key] = hal_.pinLevel(ASSIGNED_PINS[i].gpio) ? 1 : 0;
  }
}

void Bench::fillIo(JsonDocument& doc, uint32_t now) {
  doc["ev"] = "io";
  doc["t"] = now;
  doc["en"] = hal_.driversEnabled();

  JsonObject adv = doc["adv"].to<JsonObject>();
  adv["mm"] = r3(advStepsToMm(hal_.axisPosition(Axis::Adv)));
  adv["mv"] = move_[0].active;

  JsonObject rot = doc["rot"].to<JsonObject>();
  rot["deg"] = r3(rotStepsToDeg(hal_.axisPosition(Axis::Rot)));
  rot["mv"] = move_[1].active;

  JsonObject sv = doc["servo"].to<JsonObject>();
  sv["on"] = hal_.servoAttached();
  sv["us"] = hal_.servoPhysUs();
  sv["mv"] = servo_.slewing;
  const char* at = "";
  if (servo_.known) {
    const int32_t cur = (int32_t)lround(servo_.cur);
    if (cur >= servoLogicalMax(cfg_)) at = "out";
    if (cur <= servoLogicalMin(cfg_)) at = "in";
  }
  sv["at"] = at;

  JsonObject ah = doc["advHome"].to<JsonObject>();
  ah["raw"] = hal_.advHomeRaw() ? 1 : 0;
  ah["on"] = hal_.advHomePressed();
  ah["n"] = advHome_.count;

  JsonObject rh = doc["rotHome"].to<JsonObject>();
  rh["raw"] = hal_.rotHomeRaw() ? 1 : 0;
  rh["on"] = hal_.rotHomeActive();
  rh["n"] = rotHome_.count;

  JsonObject f = doc["force"].to<JsonObject>();
  const int32_t raw = hal_.forceRaw();
  f["ok"] = force_.ok;
  f["raw"] = raw;
  f["val"] = hal_.forceSign() * (raw - force_.tareRaw);
  f["noise"] = forceNoise();
  f["sps"] = force_.sps;
  f["rail"] = force_.ok && (raw >= 8388607 || raw <= -8388608);

  JsonObject d = doc["depth"].to<JsonObject>();
  const bool dok = depth_.polled && depth_.last.status == DepthStatus::Ok;
  d["ok"] = dok;
  d["mag"] = dok ? magnetName(depth_.last) : "none";
  d["raw"] = dok ? depth_.last.raw : 0;
  d["deg"] = r3(hal_.depthCounts() * kin::AS5600_DEG_PER_COUNT);
  d["agc"] = dok ? depth_.last.agc : 0;

  if (pulse_.active) doc["pulse"] = hal_.pulsePin();
  if (debugOn_) fillPins(doc["pins"].to<JsonObject>());
}

void Bench::emitCfg(const Cmd* c) {
  JsonDocument doc;
  doc["ev"] = "cfg";
  if (c) Proto::setId(doc, *c);
  doc["saved"] = cfg_ == savedCfg_;
  configToJson(cfg_, doc["cfg"].to<JsonObject>());
  proto_.emit(doc);
}

// --------------------------------------------------------- commands
void Bench::cmdHello(const Cmd& c) {
  JsonDocument doc;
  doc["ev"] = "hello";
  Proto::setId(doc, c);
  doc["fw"] = FW_VERSION;
  doc["proto"] = PROTO_VERSION;
  doc["mode"] = "bench";
  doc["board"] = "esp32-s3";
  doc["reset"] = hal_.resetReason();
  doc["uptime"] = hal_.nowMs() - bootMs_;
  proto_.emit(doc);
  proto_.ack(c);
}

void Bench::cmdCfgGet(const Cmd& c) {
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdCfgSet(const Cmd& c) {
  const char* key = getString(c.args, "key");
  JsonVariantConst value = c.args["value"];
  if (!key || value.isNull()) {
    proto_.err(c, err::BAD_ARG, "needs \"key\" (string) and \"value\"");
    return;
  }
  if (anyMotion() || pulse_.active) {
    proto_.err(c, err::BUSY, "something is moving: stop first");
    return;
  }
  Config next = cfg_;
  switch (configSet(next, key, value)) {
    case CfgErr::UnknownKey:
      proto_.err(c, err::UNKNOWN_KEY, "no such config key");
      return;
    case CfgErr::BadType:
      proto_.err(c, err::BAD_ARG, "wrong type for this key");
      return;
    case CfgErr::OutOfRange:
      proto_.err(c, err::OUT_OF_RANGE,
                 "servo pulses must stay in 600..2400 us with minUs + 50 <= maxUs");
      return;
    case CfgErr::Ok:
      break;
  }
  const bool enableChanged = next.invEnable != cfg_.invEnable;
  const bool servoChanged = next.invServo != cfg_.invServo ||
                            next.servoMinUs != cfg_.servoMinUs ||
                            next.servoMaxUs != cfg_.servoMaxUs;
  const bool homeChanged = next.invAdvHome != cfg_.invAdvHome ||
                           next.invRotHome != cfg_.invRotHome;
  cfg_ = next;
  if (enableChanged) {
    // The meaning of the EN level just flipped: put the line at "off" for
    // the new polarity.
    hal_.driversEnable(false);
  }
  if (servoChanged) {
    // The pulse-to-position mapping or the limits changed: let go of the
    // servo. The next attach starts from its last pulse, inside the limits.
    hal_.servoRelease();
    if (servo_.known) {
      servo_.cur = servo_.tgt =
          servoClampLogical(cfg_, servoPhysToLogical(cfg_, hal_.servoPhysUs()));
    }
  }
  if (homeChanged) resetHome();
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdCfgSave(const Cmd& c) {
  if (anyMotion()) {
    proto_.err(c, err::BUSY, "something is moving: stop first");
    return;
  }
  if (!store_.save(configSerialize(cfg_))) {
    proto_.err(c, err::STORE, "could not write the config to flash");
    return;
  }
  savedCfg_ = cfg_;
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdCfgReset(const Cmd& c) {
  if (anyMotion() || pulse_.active) {
    proto_.err(c, err::BUSY, "something is moving: stop first");
    return;
  }
  cfg_ = Config();
  hal_.driversEnable(false);
  hal_.servoRelease();
  servo_ = Servo();
  resetHome();
  if (!store_.clear()) {
    proto_.err(c, err::STORE, "could not erase the stored config");
    return;
  }
  savedCfg_ = cfg_;
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdRead(const Cmd& c) {
  JsonDocument doc;
  fillIo(doc, hal_.nowMs());
  Proto::setId(doc, c);
  proto_.emit(doc);
  proto_.ack(c);
}

void Bench::cmdWatch(const Cmd& c) {
  bool on = false;
  if (!getBool(c.args, "on", on)) {
    proto_.err(c, err::BAD_ARG, "needs \"on\" (true or false)");
    return;
  }
  double hz = lim::WATCH_DEFAULT_HZ;
  if (!c.args["hz"].isNull()) {
    if (!getNumber(c.args, "hz", hz)) {
      proto_.err(c, err::BAD_ARG, "\"hz\" must be a number");
      return;
    }
    if (hz < lim::WATCH_MIN_HZ || hz > lim::WATCH_MAX_HZ) {
      proto_.err(c, err::OUT_OF_RANGE, "\"hz\" must be 1..20");
      return;
    }
  }
  watchOn_ = on;
  watchPeriodMs_ = (uint32_t)lround(1000.0 / hz);
  watchNextMs_ = hal_.nowMs() + watchPeriodMs_;
  proto_.ack(c);
}

void Bench::cmdIdentify(const Cmd& c) {
  ident_.active = true;
  ident_.hasId = c.hasId;
  ident_.id = c.id;
  ident_.startMs = hal_.nowMs();
  ident_.led = true;
  hal_.ledSet(true);
  proto_.ack(c);
}

void Bench::cmdI2cScan(const Cmd& c) {
  if (scan_.active) {
    proto_.err(c, err::BUSY, "an I2C scan is already running");
    return;
  }
  scan_ = Scan();
  scan_.active = true;
  scan_.hasId = c.hasId;
  scan_.id = c.id;
  scan_.next = 0x08;
  proto_.ack(c);
}

void Bench::cmdEnable(const Cmd& c) {
  bool on = false;
  if (!getBool(c.args, "on", on)) {
    proto_.err(c, err::BAD_ARG, "needs \"on\" (true or false)");
    return;
  }
  if (pulse_.active) {
    proto_.err(c, err::BUSY, "a pin is being pulsed: turn the pulse off first");
    return;
  }
  if (move_[0].active || move_[1].active) {
    proto_.err(c, err::BUSY, "a motor is moving: use stop");
    return;
  }
  hal_.driversEnable(on);
  touch(hal_.nowMs());
  proto_.ack(c);
}

void Bench::cmdAxis(const Cmd& c, Axis a) {
  const bool adv = a == Axis::Adv;
  const char* dir = getString(c.args, "dir");
  int sign = 0;
  if (dir) {
    if (adv) {
      if (!strcmp(dir, "toward")) sign = 1;
      if (!strcmp(dir, "away")) sign = -1;
    } else {
      if (!strcmp(dir, "plus")) sign = 1;
      if (!strcmp(dir, "minus")) sign = -1;
    }
  }
  if (sign == 0) {
    proto_.err(c, err::BAD_ARG,
               adv ? "\"dir\" must be \"toward\" or \"away\" (from the phantom)"
                   : "\"dir\" must be \"plus\" or \"minus\" (theta)");
    return;
  }
  const char* amountKey = adv ? "mm" : "deg";
  double amount = 0;
  if (!getNumber(c.args, amountKey, amount)) {
    proto_.err(c, err::BAD_ARG, adv ? "needs \"mm\" (a number)"
                                    : "needs \"deg\" (a number)");
    return;
  }
  const double maxAmount =
      adv ? lim::ADV_MAX_MM_PER_CMD : lim::ROT_MAX_DEG_PER_CMD;
  if (!(amount > 0) || amount > maxAmount) {
    proto_.err(c, err::OUT_OF_RANGE,
               adv ? "one advance command moves more than 0 and at most 10 mm"
                   : "one rotation command moves more than 0 and at most 45 deg");
    return;
  }
  const double maxSpeed =
      adv ? lim::ADV_MAX_SPEED_MM_S : lim::ROT_MAX_SPEED_DEG_S;
  double speed = adv ? lim::ADV_DEFAULT_SPEED_MM_S : lim::ROT_DEFAULT_SPEED_DEG_S;
  if (!c.args["speed"].isNull()) {
    if (!getNumber(c.args, "speed", speed)) {
      proto_.err(c, err::BAD_ARG, "\"speed\" must be a number");
      return;
    }
    if (!(speed > 0) || speed > maxSpeed) {
      proto_.err(c, err::OUT_OF_RANGE,
                 adv ? "\"speed\" must be above 0 and at most 5 mm/s"
                     : "\"speed\" must be above 0 and at most 30 deg/s");
      return;
    }
  }
  const double perUnit = adv ? kin::ADV_STEPS_PER_MM : kin::ROT_STEPS_PER_DEG;
  const int32_t steps =
      sign * (adv ? advMmToSteps(amount) : rotDegToSteps(amount));
  if (steps == 0) {
    proto_.err(c, err::OUT_OF_RANGE, "smaller than one microstep");
    return;
  }
  if (anyMotion() || pulse_.active) {
    proto_.err(c, err::BUSY, "another action is still running");
    return;
  }
  if (adv && sign < 0 && hal_.advHomePressed()) {
    proto_.err(c, err::HOME_PRESSED,
               "the advance home input reads pressed: not moving further "
               "away from the phantom");
    return;
  }
  if (!adv) {
    const double net =
        rotStepsToDeg(hal_.axisPosition(Axis::Rot)) + sign * amount;
    if (fabs(net) > lim::ROT_WIND_LIMIT_DEG) {
      proto_.err(c, err::WIND_LIMIT,
                 "that would wind the shaft past 370 deg from where it "
                 "started: turn it back, or send bench.zero");
      return;
    }
  }
  uint32_t sps = (uint32_t)lround(speed * perUnit);
  if (sps < 1) sps = 1;
  const uint32_t cap = Hal::axisMaxStepsPerSec(a);
  if (sps > cap) sps = cap;
  const double accelUnits = adv ? lim::ADV_ACCEL_MM_S2 : lim::ROT_ACCEL_DEG_S2;

  const uint32_t now = hal_.nowMs();
  Move& m = move_[(int)a];
  m = Move();
  m.active = true;
  m.hasId = c.hasId;
  m.id = c.id;
  m.steps = steps;
  m.sps = sps;
  m.accel = (uint32_t)lround(accelUnits * perUnit);
  m.homeAtStart = adv && hal_.advHomePressed();
  if (hal_.driversEnabled()) {
    m.startAtMs = now;
  } else {
    hal_.driversEnable(true);
    m.startAtMs = now + lim::ENABLE_SETTLE_MS;
  }
  touch(now);
  proto_.ack(c);
}

void Bench::cmdServoAttach(const Cmd& c) {
  double us = 0;
  const bool hasUs = !c.args["us"].isNull();
  if (hasUs) {
    if (!getNumber(c.args, "us", us)) {
      proto_.err(c, err::BAD_ARG, "\"us\" must be a number");
      return;
    }
    if (us < lim::SERVO_HARD_MIN_US || us > lim::SERVO_HARD_MAX_US) {
      proto_.err(c, err::OUT_OF_RANGE, "\"us\" must be 600..2400");
      return;
    }
  }
  if (servo_.slewing) {
    proto_.err(c, err::BUSY, "the servo is moving");
    return;
  }
  if (hal_.servoAttached() && hasUs) {
    // Jumping an attached servo to a new pulse would bypass the slew limit.
    proto_.err(c, err::BUSY,
               "already attached: release the servo first to restart it at "
               "another pulse");
    return;
  }
  if (!hal_.servoAttached()) {
    int32_t start;
    if (hasUs) {
      start = servoPhysToLogical(cfg_, (uint16_t)lround(us));
    } else if (servo_.known) {
      start = (int32_t)lround(servo_.cur);
    } else {
      start = servoPhysToLogical(cfg_, cfg_.servoStartUs);
    }
    const uint16_t applied = hal_.servoWrite(start);
    servo_.cur = servo_.tgt = applied;
    servo_.lastWritten = applied;
    servo_.known = true;
  }
  touch(hal_.nowMs());
  JsonDocument extra;
  extra["us"] = hal_.servoPhysUs();
  proto_.ack(c, extra);
}

void Bench::cmdServo(const Cmd& c) {
  const char* dir = getString(c.args, "dir");
  int sign = 0;
  if (dir && !strcmp(dir, "out")) sign = 1;
  if (dir && !strcmp(dir, "in")) sign = -1;
  if (sign == 0) {
    proto_.err(c, err::BAD_ARG, "\"dir\" must be \"out\" or \"in\"");
    return;
  }
  double deg = 0;
  if (!getNumber(c.args, "deg", deg)) {
    proto_.err(c, err::BAD_ARG, "needs \"deg\" (a number)");
    return;
  }
  if (!(deg > 0) || deg > lim::SERVO_MAX_DEG_PER_CMD) {
    proto_.err(c, err::OUT_OF_RANGE,
               "one servo command moves more than 0 and at most 5 deg");
    return;
  }
  if (!hal_.servoAttached() || !servo_.known) {
    proto_.err(c, err::NOT_ATTACHED,
               "send bench.servo.attach first (the servo will jump to its "
               "start position)");
    return;
  }
  if (anyMotion() || pulse_.active) {
    proto_.err(c, err::BUSY, "another action is still running");
    return;
  }
  const double want = servo_.cur + sign * deg * kin::SERVO_US_PER_DEG;
  const double tgt = servoClampLogical(cfg_, (int32_t)lround(want));
  if (fabs(tgt - servo_.cur) < 0.5) {
    proto_.err(c, err::SERVO_LIMIT,
               sign > 0 ? "already at the \"tip out\" limit"
                        : "already at the \"tip back in\" limit");
    return;
  }
  const uint32_t now = hal_.nowMs();
  servo_.tgt = tgt;
  servo_.slewing = true;
  servo_.hasId = c.hasId;
  servo_.id = c.id;
  servo_.lastMs = now;
  touch(now);
  proto_.ack(c);
}

void Bench::cmdServoMark(const Cmd& c) {
  const char* which = getString(c.args, "limit");
  const bool out = which && !strcmp(which, "out");
  const bool in = which && !strcmp(which, "in");
  if (!out && !in) {
    proto_.err(c, err::BAD_ARG, "\"limit\" must be \"out\" or \"in\"");
    return;
  }
  if (!hal_.servoAttached() || !servo_.known) {
    proto_.err(c, err::NOT_ATTACHED, "attach and position the servo first");
    return;
  }
  if (servo_.slewing) {
    proto_.err(c, err::BUSY, "the servo is moving");
    return;
  }
  const uint16_t phys = hal_.servoPhysUs();
  Config next = cfg_;
  // "out" is the larger pulse unless the servo is flagged as reversed.
  const bool physIsMax = out != cfg_.invServo;
  if (physIsMax) {
    if (next.servoMinUs + lim::SERVO_MIN_SPAN_US > phys) {
      proto_.err(c, err::OUT_OF_RANGE,
                 "the two limits must be at least 50 us apart");
      return;
    }
    next.servoMaxUs = phys;
  } else {
    if (phys + lim::SERVO_MIN_SPAN_US > next.servoMaxUs) {
      proto_.err(c, err::OUT_OF_RANGE,
                 "the two limits must be at least 50 us apart");
      return;
    }
    next.servoMinUs = phys;
  }
  if (out) {
    next.servoOutSet = true;
  } else {
    next.servoInSet = true;
  }
  cfg_ = next;
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdServoClear(const Cmd& c) {
  if (servo_.slewing) {
    proto_.err(c, err::BUSY, "the servo is moving");
    return;
  }
  cfg_.servoMinUs = lim::SERVO_HARD_MIN_US;
  cfg_.servoMaxUs = lim::SERVO_HARD_MAX_US;
  cfg_.servoInSet = false;
  cfg_.servoOutSet = false;
  emitCfg(&c);
  proto_.ack(c);
}

void Bench::cmdServoRelease(const Cmd& c) {
  if (servo_.slewing) {
    servo_.slewing = false;
    servo_.tgt = servo_.cur;
  }
  hal_.servoRelease();
  proto_.ack(c);
}

void Bench::cmdTare(const Cmd& c) {
  if (!force_.ok) {
    proto_.err(c, err::NOT_READY, "the HX711 is not delivering samples");
    return;
  }
  if (force_.tareActive) {
    proto_.err(c, err::BUSY, "a tare is already running");
    return;
  }
  force_.tareActive = true;
  force_.tareHasId = c.hasId;
  force_.tareId = c.id;
  force_.tareSum = 0;
  force_.tareN = 0;
  force_.tareDeadlineMs = hal_.nowMs() + lim::TARE_TIMEOUT_MS;
  proto_.ack(c);
}

void Bench::cmdZero(const Cmd& c) {
  if (anyMotion()) {
    proto_.err(c, err::BUSY, "something is moving: stop first");
    return;
  }
  hal_.axisZero(Axis::Adv);
  hal_.axisZero(Axis::Rot);
  hal_.depthZero();
  advHome_.count = 0;
  rotHome_.count = 0;
  proto_.ack(c);
}

void Bench::cmdDebug(const Cmd& c) {
  bool on = false;
  if (!getBool(c.args, "on", on)) {
    proto_.err(c, err::BAD_ARG, "needs \"on\" (true or false)");
    return;
  }
  if (!on) endPulse("off");
  debugOn_ = on;
  proto_.ack(c);
}

void Bench::cmdPins(const Cmd& c) {
  JsonDocument doc;
  doc["ev"] = "pins";
  Proto::setId(doc, c);
  JsonArray arr = doc["pins"].to<JsonArray>();
  for (size_t i = 0; i < ASSIGNED_PIN_COUNT; i++) {
    const PinInfo& p = ASSIGNED_PINS[i];
    JsonObject o = arr.add<JsonObject>();
    o["gpio"] = p.gpio;
    o["net"] = p.net;
    o["dir"] = pinDirName(p.dir);
    o["pulse"] = p.pulsable;
    o["level"] = hal_.pinLevel(p.gpio) ? 1 : 0;
  }
  proto_.emit(doc);
  proto_.ack(c);
}

void Bench::cmdPulse(const Cmd& c) {
  bool on = false;
  if (!getBool(c.args, "on", on)) {
    proto_.err(c, err::BAD_ARG, "needs \"on\" (true or false)");
    return;
  }
  if (!on) {
    endPulse("off");
    proto_.ack(c);
    return;
  }
  double gpioNum = 0;
  if (!getNumber(c.args, "gpio", gpioNum) || gpioNum != floor(gpioNum)) {
    proto_.err(c, err::BAD_ARG, "needs \"gpio\" (a whole number)");
    return;
  }
  if (!debugOn_) {
    proto_.err(c, err::DEBUG_OFF, "turn debug mode on first (bench.debug)");
    return;
  }
  const PinInfo* info =
      (gpioNum >= 0 && gpioNum < 64) ? findPin((int)gpioNum) : nullptr;
  if (!info) {
    proto_.err(c, err::BAD_PIN, "not one of the 12 assigned pins");
    return;
  }
  if (!info->pulsable) {
    proto_.err(c, err::BAD_PIN,
               info->gpio == pins::SERVO_PWM
                   ? "the servo signal is not pulsed: a long pulse would "
                     "drive the servo to an end stop"
                   : "this pin is an input or the shared I2C bus");
    return;
  }
  if (pulse_.active) {
    proto_.err(c, err::BUSY, "another pin is being pulsed");
    return;
  }
  if (anyMotion() || hal_.driversEnabled()) {
    proto_.err(c, err::BUSY, "release the motors first (stop)");
    return;
  }
  if (!hal_.pulseBegin(info->gpio)) {
    proto_.err(c, err::FAULT, "could not take over the pin");
    return;
  }
  const uint32_t now = hal_.nowMs();
  pulse_.active = true;
  pulse_.hasId = c.hasId;
  pulse_.id = c.id;
  pulse_.level = false;
  pulse_.startMs = now;
  pulse_.nextToggleMs = now + lim::PULSE_HALF_PERIOD_MS;
  touch(now);
  proto_.ack(c);
}

}  // namespace pm
