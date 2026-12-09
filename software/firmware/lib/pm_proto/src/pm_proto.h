// pm_proto: newline-delimited JSON framing, command dispatch and replies.
// Hardware-free. The single written source of the protocol is
// docs/bench/protocol.md; firmware/test/fixtures/protocol-fixtures.json holds
// the examples that both this firmware and the TypeScript side must pass.
#pragma once

#include <ArduinoJson.h>
#include <functional>
#include <stdint.h>
#include <string>
#include <vector>

#include "pm_config.h"

namespace pm {

// Where reply lines go (both USB ports on the board, a buffer in tests).
class LineSink {
 public:
  virtual ~LineSink() {}
  // `line` has no trailing newline; the sink adds it.
  virtual void writeLine(const char* line, size_t len) = 0;
  // Bytes that can be written right now without blocking.
  virtual size_t space() { return SIZE_MAX; }
};

// Collects bytes into lines. A line longer than lim::MAX_LINE_BYTES is dropped
// whole and reported once, so a stuck sender cannot fill memory.
class LineBuffer {
 public:
  enum class Result : uint8_t { None, Line, Overflow };
  // Feed one byte. On Line, `line()` holds the text (without the newline).
  Result push(char c);
  const std::string& line() const { return line_; }

 private:
  std::string buf_;
  std::string line_;
  bool overflow_ = false;
};

// Error codes used in {"ev":"err"} replies.
namespace err {
constexpr const char* BAD_JSON = "bad_json";
constexpr const char* TOO_LONG = "too_long";
constexpr const char* BAD_CMD = "bad_cmd";
constexpr const char* UNKNOWN_CMD = "unknown_cmd";
constexpr const char* BAD_ID = "bad_id";
constexpr const char* BAD_ARG = "bad_arg";
constexpr const char* OUT_OF_RANGE = "out_of_range";
constexpr const char* UNKNOWN_KEY = "unknown_key";
constexpr const char* BUSY = "busy";
constexpr const char* HOME_PRESSED = "home_pressed";
constexpr const char* WIND_LIMIT = "wind_limit";
constexpr const char* SERVO_LIMIT = "servo_limit";
constexpr const char* NOT_ATTACHED = "not_attached";
constexpr const char* NOT_READY = "not_ready";
constexpr const char* DEBUG_OFF = "debug_off";
constexpr const char* BAD_PIN = "bad_pin";
constexpr const char* STORE = "store";
constexpr const char* FAULT = "fault";
}  // namespace err

struct Cmd {
  const char* name = "";
  bool hasId = false;
  uint32_t id = 0;
  JsonObjectConst args;  // the whole command object
};

class Proto {
 public:
  using Handler = std::function<void(const Cmd&)>;

  explicit Proto(LineSink& sink) : sink_(sink) {}

  // Register a command. `idOptional` commands (hello, stop) also run
  // without an id and then reply with "id":null.
  void on(const char* name, Handler h, bool idOptional = false);
  std::vector<std::string> commandNames() const;

  // One complete line from the host.
  void handleLine(const std::string& line, uint32_t nowMs);
  // The host sent a line longer than lim::MAX_LINE_BYTES.
  void handleOverflow();

  // ---- replies ----
  void ack(const Cmd& c);
  void ack(const Cmd& c, JsonDocument& extra);  // extra fields ride on the ack
  void err(const Cmd& c, const char* code, const char* msg);
  // Send any event. Droppable events (the io stream) are skipped when the
  // sink has no room, so streaming can never delay an ack or block the loop.
  // Returns false if the event was dropped.
  bool emit(JsonDocument& doc, bool droppable = false);
  // Put "id": <id> or "id": null on an event.
  static void setId(JsonDocument& doc, const Cmd& c);

  // ---- host liveness ----
  bool everHeard() const { return everHeard_; }
  uint32_t lastHeardMs() const { return lastHeardMs_; }
  uint32_t dropped() const { return dropped_; }

 private:
  struct Entry {
    std::string name;
    Handler handler;
    bool idOptional;
  };
  void errNoCmd(const char* code, const char* msg);

  LineSink& sink_;
  std::vector<Entry> table_;
  bool everHeard_ = false;
  uint32_t lastHeardMs_ = 0;
  uint32_t dropped_ = 0;
};

}  // namespace pm
