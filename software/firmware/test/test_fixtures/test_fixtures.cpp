// Runs every case in test/fixtures/protocol-fixtures.json against the real
// Proto + Bench on the fake board. The TypeScript side (ui/tester) loads the
// same file; a disagreement between the two is a failed gate.
//
// Runner rules (the same ones docs/bench/protocol.md gives the TS runner):
//  - each case starts from a fresh board: default config, nothing stored,
//    "bench default state", then `init` knobs, boot, `boot_ms` of time;
//  - a step applies `set` knobs and/or sends one line (`send` as JSON,
//    `raw` as is), then lets `wait_ms` pass with no traffic; `repeat` does
//    that N times;
//  - `expect`: patterns that must appear, in this order, among the events
//    emitted during the step (other events may sit between them);
//  - `never`: patterns that must not match any event of the step.
#include <unity.h>

#include <fstream>
#include <set>
#include <sstream>
#include <stdlib.h>
#include <string>
#include <vector>

#include "pm_testkit.h"

using namespace pm;

static JsonDocument g_fx;
static bool g_loaded = false;

void setUp() {}
void tearDown() {}

static std::string fixturesPath() {
  const char* env = getenv("PM_FIXTURES");
  // `pio test` runs the program from the project folder (firmware/).
  return env ? env : "test/fixtures/protocol-fixtures.json";
}

static void load() {
  if (g_loaded) return;
  std::ifstream in(fixturesPath());
  TEST_ASSERT_TRUE_MESSAGE(in.good(), "cannot open protocol-fixtures.json");
  std::stringstream ss;
  ss << in.rdbuf();
  const std::string text = ss.str();
  DeserializationError e = deserializeJson(g_fx, text);
  TEST_ASSERT_TRUE_MESSAGE(e == DeserializationError::Ok, e.c_str());
  g_loaded = true;
}

static std::string toText(JsonVariantConst v) {
  std::string s;
  serializeJson(v, s);
  return s;
}

static void applyKnobs(Rig& r, JsonObjectConst knobs) {
  for (JsonPairConst kv : knobs) {
    const std::string k = kv.key().c_str();
    JsonVariantConst v = kv.value();
    if (k == "adv_home_raw") {
      r.hal.levels[pins::ADV_HOME] = v.as<bool>();
    } else if (k == "rot_home_raw") {
      r.hal.levels[pins::ROT_HOME] = v.as<bool>();
    } else if (k == "as5600_missing") {
      r.hal.as5600Present = !v.as<bool>();
    } else if (k == "i2c_stuck") {
      r.hal.i2cStuck = v.as<bool>();
    } else if (k == "hx711_not_ready") {
      r.hal.hxReady = !v.as<bool>();
    } else if (k == "hx_raw") {
      r.hal.hxValue = v.as<int32_t>();
    } else if (k == "as5600_raw") {
      r.hal.asRaw = v.as<uint16_t>();
    } else if (k == "as5600_magnet") {
      const std::string m = v.as<const char*>();
      if (m == "ok") r.hal.asMagnet = AS5600_MD;
      else if (m == "weak") r.hal.asMagnet = AS5600_ML;
      else if (m == "strong") r.hal.asMagnet = AS5600_MD | AS5600_MH;
      else if (m == "none") r.hal.asMagnet = 0;
      else TEST_FAIL_MESSAGE("unknown as5600_magnet value in fixtures");
    } else {
      TEST_FAIL_MESSAGE(("unknown knob in fixtures: " + k).c_str());
    }
  }
}

// Returns "" when the step passes, else a description of the failure.
static std::string runStep(Rig& r, JsonObjectConst step) {
  const size_t start = r.sink.lines.size();
  const uint32_t repeat = step["repeat"] | 1u;
  const uint32_t wait = step["wait_ms"] | 0u;
  for (uint32_t n = 0; n < repeat; n++) {
    if (step["set"].is<JsonObjectConst>()) applyKnobs(r, step["set"]);
    if (step["send"].is<JsonObjectConst>()) {
      r.proto.handleLine(toText(step["send"]), r.hal.nowMs());
    }
    if (step["raw"].is<const char*>()) {
      const std::string raw = std::string(step["raw"].as<const char*>()) + "\n";
      for (char c : raw) {
        switch (r.lineBuffer.push(c)) {
          case LineBuffer::Result::Line:
            r.proto.handleLine(r.lineBuffer.line(), r.hal.nowMs());
            break;
          case LineBuffer::Result::Overflow:
            r.proto.handleOverflow();
            break;
          default:
            break;
        }
      }
    }
    r.run(wait);
  }

  std::vector<JsonDocument> events;
  for (size_t i = start; i < r.sink.lines.size(); i++) {
    JsonDocument d;
    if (deserializeJson(d, r.sink.lines[i]) != DeserializationError::Ok) {
      return "the board emitted a line that is not JSON: " + r.sink.lines[i];
    }
    events.push_back(d);
  }
  auto got = [&]() {
    std::string s = "\n      got:";
    for (size_t i = start; i < r.sink.lines.size(); i++) {
      if (r.sink.lines[i].find("\"ev\":\"io\"") != std::string::npos &&
          r.sink.lines.size() - start > 12) {
        continue;  // keep long listings readable
      }
      s += "\n        " + r.sink.lines[i];
    }
    return s;
  };

  size_t at = 0;
  for (JsonVariantConst pat : step["expect"].as<JsonArrayConst>()) {
    bool found = false;
    for (; at < events.size(); at++) {
      if (jsonMatch(pat, events[at].as<JsonVariantConst>())) {
        found = true;
        at++;
        break;
      }
    }
    if (!found) return "expected (in order) " + toText(pat) + got();
  }
  for (JsonVariantConst pat : step["never"].as<JsonArrayConst>()) {
    for (const JsonDocument& ev : events) {
      if (jsonMatch(pat, ev.as<JsonVariantConst>())) {
        return "must never see " + toText(pat) + got();
      }
    }
  }
  return "";
}

void test_fixture_file_matches_this_firmware_version() {
  load();
  TEST_ASSERT_EQUAL_INT(1, g_fx["format"].as<int>());
  TEST_ASSERT_EQUAL_STRING(FW_VERSION, g_fx["fw"].as<const char*>());
  TEST_ASSERT_EQUAL_INT(PROTO_VERSION, g_fx["proto"].as<int>());
}

void test_fixture_command_list_is_the_firmware_command_table() {
  load();
  Rig r;
  std::set<std::string> fw;
  for (const std::string& n : r.proto.commandNames()) fw.insert(n);
  std::set<std::string> fx;
  for (JsonVariantConst v : g_fx["commands"].as<JsonArrayConst>()) {
    fx.insert(v.as<const char*>());
  }
  for (const std::string& n : fw) {
    TEST_ASSERT_TRUE_MESSAGE(fx.count(n), ("firmware command missing from fixtures: " + n).c_str());
  }
  for (const std::string& n : fx) {
    TEST_ASSERT_TRUE_MESSAGE(fw.count(n), ("fixture command unknown to firmware: " + n).c_str());
  }
  TEST_ASSERT_EQUAL_UINT(fw.size(), r.proto.commandNames().size());  // no duplicates
}

void test_every_command_is_exercised_by_a_fixture() {
  load();
  std::set<std::string> used;
  for (JsonObjectConst c : g_fx["cases"].as<JsonArrayConst>()) {
    for (JsonObjectConst s : c["steps"].as<JsonArrayConst>()) {
      const char* cmd = s["send"]["cmd"] | (const char*)nullptr;
      if (cmd) used.insert(cmd);
    }
  }
  Rig r;
  for (const std::string& n : r.proto.commandNames()) {
    TEST_ASSERT_TRUE_MESSAGE(used.count(n), ("no fixture sends " + n).c_str());
  }
}

void test_every_reachable_error_code_is_exercised_by_a_fixture() {
  load();
  std::set<std::string> seen;
  for (JsonObjectConst c : g_fx["cases"].as<JsonArrayConst>()) {
    for (JsonObjectConst s : c["steps"].as<JsonArrayConst>()) {
      for (JsonObjectConst e : s["expect"].as<JsonArrayConst>()) {
        if (e["ev"] == "err") seen.insert(e["code"].as<const char*>());
      }
    }
  }
  // "store" and "fault" need a broken flash or stepper driver: they are
  // covered in test_bench, not here.
  const char* codes[] = {err::BAD_JSON,    err::TOO_LONG,     err::BAD_CMD,
                         err::UNKNOWN_CMD, err::BAD_ID,       err::BAD_ARG,
                         err::OUT_OF_RANGE, err::UNKNOWN_KEY, err::BUSY,
                         err::HOME_PRESSED, err::WIND_LIMIT,  err::SERVO_LIMIT,
                         err::NOT_ATTACHED, err::NOT_READY,   err::DEBUG_OFF,
                         err::BAD_PIN};
  for (const char* code : codes) {
    TEST_ASSERT_TRUE_MESSAGE(seen.count(code), (std::string("no fixture expects err ") + code).c_str());
  }
}

void test_fixture_default_config_is_the_firmware_default() {
  load();
  JsonDocument mine;
  configToJson(Config(), mine.to<JsonObject>());
  JsonVariantConst theirs = g_fx["default_cfg"];
  TEST_ASSERT_TRUE(jsonMatch(theirs, mine.as<JsonVariantConst>()));
  TEST_ASSERT_TRUE(jsonMatch(mine.as<JsonVariantConst>(), theirs));
}

void test_all_fixture_cases() {
  load();
  const uint32_t bootMs = g_fx["boot_ms"] | 100u;
  int failed = 0;
  int total = 0;
  int steps = 0;
  std::string report;
  for (JsonObjectConst c : g_fx["cases"].as<JsonArrayConst>()) {
    total++;
    Rig r;
    if (c["init"].is<JsonObjectConst>()) applyKnobs(r, c["init"]);
    r.boot();
    r.run(bootMs);
    r.clear();
    int index = 0;
    for (JsonObjectConst s : c["steps"].as<JsonArrayConst>()) {
      index++;
      steps++;
      const std::string why = runStep(r, s);
      if (!why.empty()) {
        failed++;
        report += "\n  CASE \"" + std::string(c["name"].as<const char*>()) +
                  "\" step " + std::to_string(index) + " " + toText(s["send"]) +
                  "\n    " + why;
        break;
      }
    }
  }
  printf("fixtures: %d cases, %d steps run, %d cases failed\n", total, steps, failed);
  if (failed) {
    printf("%s\n", report.c_str());
    TEST_FAIL_MESSAGE("fixture cases failed (see the listing above)");
  }
  TEST_ASSERT_TRUE(total >= 60);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_fixture_file_matches_this_firmware_version);
  RUN_TEST(test_fixture_command_list_is_the_firmware_command_table);
  RUN_TEST(test_every_command_is_exercised_by_a_fixture);
  RUN_TEST(test_every_reachable_error_code_is_exercised_by_a_fixture);
  RUN_TEST(test_fixture_default_config_is_the_firmware_default);
  RUN_TEST(test_all_fixture_cases);
  return UNITY_END();
}
