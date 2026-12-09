// pm_testkit: a whole pretend board for the native tests (header only).
// FakeHal + in-memory config store + captured output + the real Proto and
// Bench. Not part of the firmware image: only test programs include it.
#pragma once

#include <ArduinoJson.h>
#include <math.h>
#include <string.h>
#include <string>
#include <vector>

#include "fake_hal.h"
#include "pm_bench.h"
#include "pm_config.h"
#include "pm_proto.h"

namespace pm {

class CaptureSink : public LineSink {
 public:
  void writeLine(const char* line, size_t len) override {
    lines.emplace_back(line, len);
  }
  size_t space() override { return room; }
  std::vector<std::string> lines;
  size_t room = SIZE_MAX;
};

// Subset match used by the tests and by the shared protocol fixtures
// (rules in docs/bench/protocol.md, "Fixtures"):
//  - object: every key in the pattern must exist in the actual value and match;
//  - "*": the key must exist, any value;
//  - numbers: equal within 0.02 (one microstep of rotation is 0.028 deg);
//  - arrays: same length, element by element;
//  - everything else: equal.
inline bool jsonMatch(JsonVariantConst pat, JsonVariantConst act) {
  if (pat.is<const char*>() && strcmp(pat.as<const char*>(), "*") == 0) {
    return !act.isUnbound();
  }
  if (act.isUnbound()) return false;
  if (pat.is<JsonObjectConst>()) {
    if (!act.is<JsonObjectConst>()) return false;
    for (JsonPairConst kv : pat.as<JsonObjectConst>()) {
      if (!jsonMatch(kv.value(), act[kv.key().c_str()])) return false;
    }
    return true;
  }
  if (pat.is<JsonArrayConst>()) {
    if (!act.is<JsonArrayConst>()) return false;
    JsonArrayConst pa = pat.as<JsonArrayConst>();
    JsonArrayConst aa = act.as<JsonArrayConst>();
    if (pa.size() != aa.size()) return false;
    for (size_t i = 0; i < pa.size(); i++) {
      if (!jsonMatch(pa[i], aa[i])) return false;
    }
    return true;
  }
  if (pat.isNull()) return act.isNull();
  if (pat.is<bool>()) return act.is<bool>() && pat.as<bool>() == act.as<bool>();
  if (pat.is<double>()) {
    if (act.is<bool>() || !act.is<double>()) return false;
    return fabs(pat.as<double>() - act.as<double>()) <= 0.02;
  }
  if (pat.is<const char*>()) {
    return act.is<const char*>() &&
           strcmp(pat.as<const char*>(), act.as<const char*>()) == 0;
  }
  return false;
}

struct Rig {
  Config cfg;
  MemoryStore store;
  FakeHal hal;
  CaptureSink sink;
  Proto proto;
  Bench bench;
  LineBuffer lineBuffer;

  Rig() : hal(cfg), proto(sink), bench(hal, proto, cfg, store) {}

  // What main.cpp does at power-up.
  void boot() {
    cfg = Bench::loadConfig(store);
    bench.begin();
  }

  // Let time pass in 1 ms loop passes, with no traffic from the host.
  void run(uint32_t ms) {
    for (uint32_t i = 0; i < ms; i++) {
      hal.advance(1);
      bench.tick();
    }
  }

  // Let time pass while a host keeps the link alive (a ping every 500 ms).
  void runAlive(uint32_t ms) {
    for (uint32_t i = 0; i < ms; i++) {
      if (i % 500 == 0) proto.handleLine("{\"cmd\":\"ping\",\"id\":999999}", hal.nowMs());
      hal.advance(1);
      bench.tick();
    }
  }

  // One command line, then one loop pass.
  void send(const std::string& line) {
    proto.handleLine(line, hal.nowMs());
    bench.tick();
  }

  // Raw bytes through the line splitter, as they would arrive on the wire.
  void sendBytes(const std::string& bytes) {
    for (char c : bytes) {
      switch (lineBuffer.push(c)) {
        case LineBuffer::Result::Line:
          proto.handleLine(lineBuffer.line(), hal.nowMs());
          break;
        case LineBuffer::Result::Overflow:
          proto.handleOverflow();
          break;
        default:
          break;
      }
    }
    bench.tick();
  }

  void clear() { sink.lines.clear(); }

  // Index of the first captured line at or after `from` that matches the
  // pattern (JSON text), or -1.
  int find(const char* patternJson, size_t from = 0) const {
    JsonDocument pat;
    if (deserializeJson(pat, patternJson) != DeserializationError::Ok) return -2;
    for (size_t i = from; i < sink.lines.size(); i++) {
      JsonDocument act;
      if (deserializeJson(act, sink.lines[i]) != DeserializationError::Ok) continue;
      if (jsonMatch(pat.as<JsonVariantConst>(), act.as<JsonVariantConst>())) {
        return (int)i;
      }
    }
    return -1;
  }
  bool has(const char* patternJson) const { return find(patternJson) >= 0; }
  int count(const char* patternJson) const {
    int n = 0;
    int at = -1;
    while ((at = find(patternJson, (size_t)(at + 1))) >= 0) n++;
    return n;
  }

  // The io snapshot the board reports right now.
  JsonDocument read() {
    const size_t before = sink.lines.size();
    send("{\"cmd\":\"bench.read\",\"id\":424242}");
    JsonDocument doc;
    for (size_t i = before; i < sink.lines.size(); i++) {
      JsonDocument d;
      deserializeJson(d, sink.lines[i]);
      if (d["ev"] == "io") doc = d;
    }
    sink.lines.resize(before);
    return doc;
  }

  std::string dump() const {
    std::string s;
    for (const std::string& l : sink.lines) {
      s += l;
      s += '\n';
    }
    return s;
  }
};

}  // namespace pm
