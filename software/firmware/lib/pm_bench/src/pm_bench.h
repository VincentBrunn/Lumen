// pm_bench: the bench-tester side of the firmware. One small, bounded action
// per command, so every wire can be checked from the browser page.
//
// This layer never mentions pin levels or step signs. It says "toward
// phantom", "theta plus", "tip out"; pm_hal turns that into electricity.
//
// Safety rules implemented here (docs/bench/firmware-safety.md):
//  - boot: drivers off, servo not driven, nothing moves;
//  - every move is bounded per command and slow;
//  - stop is immediate and releases the drivers and the servo;
//  - motion stops when the host is silent for lim::HEARTBEAT_MS;
//  - the advance axis never drives toward home while the home input is
//    pressed, and any advance move stops if the input becomes pressed;
//  - energised but idle for lim::IDLE_RELEASE_MS: everything is released;
//  - a missing or hung sensor is reported and never blocks the loop.
#pragma once

#include <stdint.h>

#include "pm_config.h"
#include "pm_hal.h"
#include "pm_proto.h"

namespace pm {

class Bench {
 public:
  Bench(Hal& hal, Proto& proto, Config& cfg, ConfigStore& store);

  // Load the stored config (defaults if there is none or it is broken).
  static Config loadConfig(ConfigStore& store);

  // Call once after the HAL is up: asserts the safe state, says "boot".
  void begin();
  // Call every loop pass (about 1 kHz). Never blocks.
  void tick();

  // Stop every motion and de-energise everything. `reason` goes into the
  // events ("stop", "heartbeat").
  void stopAll(const char* reason);

  bool anyMotion() const;
  bool energised() const;

 private:
  struct Move {
    bool active = false;
    bool started = false;
    bool hasId = false;
    uint32_t id = 0;
    uint32_t startAtMs = 0;
    int32_t steps = 0;       // logical
    uint32_t sps = 0;
    uint32_t accel = 0;
    int32_t startPos = 0;    // logical
    bool homeAtStart = false;
  };
  struct Servo {
    bool known = false;      // `cur` holds a real commanded position
    double cur = 0;          // logical us
    double tgt = 0;
    bool slewing = false;
    bool hasId = false;
    uint32_t id = 0;
    uint32_t lastMs = 0;
    int32_t lastWritten = -1;
  };
  struct Force {
    bool ok = false;
    bool errorReported = false;
    uint32_t lastSampleMs = 0;
    int32_t tareRaw = 0;
    int32_t win[16];
    uint8_t winN = 0;
    uint8_t winI = 0;
    uint32_t spsCount = 0;
    uint32_t spsWindowMs = 0;
    uint32_t sps = 0;
    bool tareActive = false;
    bool tareHasId = false;
    uint32_t tareId = 0;
    int64_t tareSum = 0;
    uint32_t tareN = 0;
    uint32_t tareDeadlineMs = 0;
  };
  struct Depth {
    bool polled = false;
    DepthRaw last;
    DepthStatus reported = DepthStatus::Ok;
    uint32_t nextPollMs = 0;
  };
  struct Home {
    bool stable = false;
    bool candidate = false;
    uint32_t candidateSinceMs = 0;
    uint32_t count = 0;
  };
  struct Scan {
    bool active = false;
    bool hasId = false;
    uint32_t id = 0;
    uint8_t next = 0;
    uint8_t found[16];
    uint8_t nFound = 0;
    uint8_t busErrors = 0;
  };
  struct Ident {
    bool active = false;
    bool hasId = false;
    uint32_t id = 0;
    uint32_t startMs = 0;
    bool led = false;
  };
  struct Pulse {
    bool active = false;
    bool hasId = false;
    uint32_t id = 0;
    bool level = false;
    uint32_t startMs = 0;
    uint32_t nextToggleMs = 0;
  };

  void registerCommands();

  // command handlers
  void cmdHello(const Cmd& c);
  void cmdCfgGet(const Cmd& c);
  void cmdCfgSet(const Cmd& c);
  void cmdCfgSave(const Cmd& c);
  void cmdCfgReset(const Cmd& c);
  void cmdRead(const Cmd& c);
  void cmdWatch(const Cmd& c);
  void cmdIdentify(const Cmd& c);
  void cmdI2cScan(const Cmd& c);
  void cmdEnable(const Cmd& c);
  void cmdAxis(const Cmd& c, Axis a);
  void cmdServoAttach(const Cmd& c);
  void cmdServo(const Cmd& c);
  void cmdServoMark(const Cmd& c);
  void cmdServoClear(const Cmd& c);
  void cmdServoRelease(const Cmd& c);
  void cmdTare(const Cmd& c);
  void cmdZero(const Cmd& c);
  void cmdDebug(const Cmd& c);
  void cmdPins(const Cmd& c);
  void cmdPulse(const Cmd& c);

  // tick parts
  void tickHeartbeat(uint32_t now);
  void tickMoves(uint32_t now);
  void tickServo(uint32_t now);
  void tickPulse(uint32_t now);
  void tickForce(uint32_t now);
  void tickDepth(uint32_t now);
  void tickHome(Home& h, bool state, uint32_t now);
  void tickScan();
  void tickIdentify(uint32_t now);
  void tickIdle(uint32_t now);
  void tickWatch(uint32_t now);

  // helpers
  void emitCfg(const Cmd* c);
  void fillIo(JsonDocument& doc, uint32_t now);
  void fillPins(JsonObject out);
  void emitMoveEnd(const char* ev, const char* reason, Axis a, Move& m);
  void endPulse(const char* reason);
  void resetHome();
  void touch(uint32_t now) { lastActiveMs_ = now; }
  int32_t forceNoise() const;
  static const char* axisName(Axis a) { return a == Axis::Adv ? "adv" : "rot"; }
  static const char* magnetName(const DepthRaw& d);

  Hal& hal_;
  Proto& proto_;
  Config& cfg_;
  ConfigStore& store_;
  Config savedCfg_;

  Move move_[AXIS_COUNT];
  Servo servo_;
  Force force_;
  Depth depth_;
  Home advHome_;
  Home rotHome_;
  Scan scan_;
  Ident ident_;
  Pulse pulse_;

  bool watchOn_ = false;
  uint32_t watchPeriodMs_ = 1000 / lim::WATCH_DEFAULT_HZ;
  uint32_t watchNextMs_ = 0;
  bool debugOn_ = false;
  bool heartbeatTripped_ = false;
  uint32_t lastActiveMs_ = 0;
  uint32_t bootMs_ = 0;
};

}  // namespace pm
