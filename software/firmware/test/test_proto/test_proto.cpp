// pm_proto: line framing, command checks, replies, host liveness.
#include <unity.h>

#include <string>

#include "pm_testkit.h"

using namespace pm;

void setUp() {}
void tearDown() {}

struct P {
  CaptureSink sink;
  Proto proto;
  int calls = 0;
  uint32_t lastId = 0;
  bool lastHasId = false;
  P() : proto(sink) {
    proto.on("go", [this](const Cmd& c) {
      calls++;
      lastId = c.id;
      lastHasId = c.hasId;
      proto.ack(c);
    });
    proto.on(
        "halt",
        [this](const Cmd& c) {
          calls++;
          lastHasId = c.hasId;
          proto.ack(c);
        },
        true);
  }
  bool has(const char* pat) {
    JsonDocument p;
    deserializeJson(p, pat);
    for (const std::string& l : sink.lines) {
      JsonDocument a;
      deserializeJson(a, l);
      if (jsonMatch(p.as<JsonVariantConst>(), a.as<JsonVariantConst>())) return true;
    }
    return false;
  }
};

// -------------------------------------------------------- LineBuffer
static std::vector<std::string> feed(LineBuffer& lb, const std::string& bytes, int* overflows = nullptr) {
  std::vector<std::string> out;
  for (char c : bytes) {
    LineBuffer::Result r = lb.push(c);
    if (r == LineBuffer::Result::Line) out.push_back(lb.line());
    if (r == LineBuffer::Result::Overflow && overflows) (*overflows)++;
  }
  return out;
}

void test_line_buffer_splits_on_newline_and_ignores_cr_and_blank_lines() {
  LineBuffer lb;
  auto lines = feed(lb, "abc\r\n\r\n\ndef\nghi");
  TEST_ASSERT_EQUAL_UINT(2, lines.size());
  TEST_ASSERT_EQUAL_STRING("abc", lines[0].c_str());
  TEST_ASSERT_EQUAL_STRING("def", lines[1].c_str());
  lines = feed(lb, "jk\n");
  TEST_ASSERT_EQUAL_STRING("ghijk", lines[0].c_str());
}

void test_line_buffer_accepts_exactly_the_maximum() {
  LineBuffer lb;
  int over = 0;
  auto lines = feed(lb, std::string(lim::MAX_LINE_BYTES, 'a') + "\n", &over);
  TEST_ASSERT_EQUAL_UINT(1, lines.size());
  TEST_ASSERT_EQUAL_UINT(lim::MAX_LINE_BYTES, lines[0].size());
  TEST_ASSERT_EQUAL_INT(0, over);
}

void test_line_buffer_drops_an_overlong_line_whole_and_recovers() {
  LineBuffer lb;
  int over = 0;
  auto lines = feed(lb, std::string(5000, 'a') + "\nok\n", &over);
  TEST_ASSERT_EQUAL_INT(1, over);
  TEST_ASSERT_EQUAL_UINT(1, lines.size());
  TEST_ASSERT_EQUAL_STRING("ok", lines[0].c_str());
}

void test_line_buffer_never_grows_without_a_newline() {
  LineBuffer lb;
  int over = 0;
  auto lines = feed(lb, std::string(200000, 'z'), &over);
  TEST_ASSERT_EQUAL_UINT(0, lines.size());
  lines = feed(lb, "\n{\"cmd\":\"go\"}\n", &over);
  TEST_ASSERT_EQUAL_INT(1, over);
  TEST_ASSERT_EQUAL_UINT(1, lines.size());
}

// ----------------------------------------------------------- dispatch
void test_valid_command_runs_and_is_acked_with_its_id() {
  P p;
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":7}", 10);
  TEST_ASSERT_EQUAL_INT(1, p.calls);
  TEST_ASSERT_EQUAL_UINT32(7, p.lastId);
  TEST_ASSERT_EQUAL_UINT(1, p.sink.lines.size());
  TEST_ASSERT_EQUAL_STRING("{\"ev\":\"ack\",\"id\":7,\"ok\":true}", p.sink.lines[0].c_str());
}

void test_id_zero_and_large_ids_are_fine() {
  P p;
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":0}", 0);
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":4294967295}", 0);
  TEST_ASSERT_EQUAL_INT(2, p.calls);
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"ack\",\"id\":0}"));
  TEST_ASSERT_EQUAL_STRING("{\"ev\":\"ack\",\"id\":4294967295,\"ok\":true}", p.sink.lines[1].c_str());
}

void test_bad_json_is_refused_and_does_not_count_as_alive() {
  P p;
  p.proto.handleLine("go go go", 5);
  p.proto.handleLine("{\"cmd\":\"go\",", 5);
  p.proto.handleLine("[]", 5);
  p.proto.handleLine("\"go\"", 5);
  p.proto.handleLine("17", 5);
  TEST_ASSERT_EQUAL_INT(0, p.calls);
  TEST_ASSERT_EQUAL_UINT(5, p.sink.lines.size());
  for (const std::string& l : p.sink.lines) {
    TEST_ASSERT_EQUAL_STRING(
        "{\"ev\":\"err\",\"id\":null,\"code\":\"bad_json\",\"msg\":\"expected one JSON object per line\"}",
        l.c_str());
  }
  TEST_ASSERT_FALSE(p.proto.everHeard());
}

void test_missing_or_non_string_cmd() {
  P p;
  p.proto.handleLine("{\"id\":4}", 0);
  p.proto.handleLine("{\"cmd\":5,\"id\":5}", 0);
  TEST_ASSERT_EQUAL_INT(0, p.calls);
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"err\",\"id\":4,\"code\":\"bad_cmd\"}"));
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"err\",\"id\":5,\"code\":\"bad_cmd\"}"));
}

void test_unknown_command() {
  P p;
  p.proto.handleLine("{\"cmd\":\"fly\",\"id\":2}", 0);
  p.proto.handleLine("{\"cmd\":\"GO\",\"id\":3}", 0);  // names are case sensitive
  TEST_ASSERT_EQUAL_INT(0, p.calls);
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"err\",\"id\":2,\"code\":\"unknown_cmd\"}"));
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"err\",\"id\":3,\"code\":\"unknown_cmd\"}"));
}

void test_id_is_required_and_must_be_a_whole_number() {
  P p;
  const char* bad[] = {
      "{\"cmd\":\"go\"}",          "{\"cmd\":\"go\",\"id\":null}",
      "{\"cmd\":\"go\",\"id\":\"1\"}", "{\"cmd\":\"go\",\"id\":1.5}",
      "{\"cmd\":\"go\",\"id\":-3}",  "{\"cmd\":\"go\",\"id\":true}",
      "{\"cmd\":\"go\",\"id\":[1]}", "{\"cmd\":\"go\",\"id\":4294967296}",
  };
  for (const char* line : bad) p.proto.handleLine(line, 0);
  TEST_ASSERT_EQUAL_INT(0, p.calls);
  TEST_ASSERT_EQUAL_UINT(8, p.sink.lines.size());
  for (const std::string& l : p.sink.lines) {
    TEST_ASSERT_TRUE_MESSAGE(l.find("\"code\":\"bad_id\"") != std::string::npos, l.c_str());
    TEST_ASSERT_TRUE_MESSAGE(l.find("\"id\":null") != std::string::npos, l.c_str());
  }
}

void test_id_optional_commands_always_run() {
  P p;
  p.proto.handleLine("{\"cmd\":\"halt\"}", 0);
  TEST_ASSERT_EQUAL_INT(1, p.calls);
  TEST_ASSERT_FALSE(p.lastHasId);
  TEST_ASSERT_EQUAL_STRING("{\"ev\":\"ack\",\"id\":null,\"ok\":true}", p.sink.lines[0].c_str());
  p.proto.handleLine("{\"cmd\":\"halt\",\"id\":\"junk\"}", 0);
  p.proto.handleLine("{\"cmd\":\"halt\",\"id\":-1}", 0);
  TEST_ASSERT_EQUAL_INT(3, p.calls);
  p.proto.handleLine("{\"cmd\":\"halt\",\"id\":12}", 0);
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"ack\",\"id\":12}"));
}

void test_err_reply_shape() {
  P p;
  Cmd c;
  c.hasId = true;
  c.id = 9;
  p.proto.err(c, err::BUSY, "why");
  TEST_ASSERT_EQUAL_STRING(
      "{\"ev\":\"err\",\"id\":9,\"code\":\"busy\",\"msg\":\"why\"}", p.sink.lines[0].c_str());
}

void test_ack_can_carry_extra_fields() {
  P p;
  Cmd c;
  c.hasId = true;
  c.id = 3;
  JsonDocument extra;
  extra["us"] = 1500;
  p.proto.ack(c, extra);
  TEST_ASSERT_EQUAL_STRING("{\"ev\":\"ack\",\"id\":3,\"ok\":true,\"us\":1500}", p.sink.lines[0].c_str());
}

void test_overflow_reply() {
  P p;
  p.proto.handleOverflow();
  TEST_ASSERT_TRUE(p.has("{\"ev\":\"err\",\"id\":null,\"code\":\"too_long\"}"));
  TEST_ASSERT_FALSE(p.proto.everHeard());
}

void test_liveness_follows_well_formed_lines() {
  P p;
  TEST_ASSERT_FALSE(p.proto.everHeard());
  p.proto.handleLine("{\"cmd\":\"fly\",\"id\":1}", 1234);  // unknown, but a live host
  TEST_ASSERT_TRUE(p.proto.everHeard());
  TEST_ASSERT_EQUAL_UINT32(1234, p.proto.lastHeardMs());
  p.proto.handleLine("garbage", 5000);
  TEST_ASSERT_EQUAL_UINT32(1234, p.proto.lastHeardMs());
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":1}", 6000);
  TEST_ASSERT_EQUAL_UINT32(6000, p.proto.lastHeardMs());
}

void test_droppable_events_are_dropped_when_the_sink_is_full_but_replies_are_not() {
  P p;
  p.sink.room = 10;
  JsonDocument io;
  io["ev"] = "io";
  io["t"] = 123456;
  TEST_ASSERT_FALSE(p.proto.emit(io, true));
  TEST_ASSERT_EQUAL_UINT(0, p.sink.lines.size());
  TEST_ASSERT_EQUAL_UINT32(1, p.proto.dropped());
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":1}", 0);
  TEST_ASSERT_EQUAL_UINT(1, p.sink.lines.size());  // the ack still went out
  p.sink.room = 1000;
  TEST_ASSERT_TRUE(p.proto.emit(io, true));
}

void test_an_oversized_event_is_dropped_not_truncated() {
  P p;
  JsonDocument big;
  big["ev"] = "x";
  big["pad"] = std::string(3000, 'q');
  TEST_ASSERT_FALSE(p.proto.emit(big));
  TEST_ASSERT_EQUAL_UINT(0, p.sink.lines.size());
}

void test_every_output_line_is_one_json_object_without_newlines() {
  P p;
  p.proto.handleLine("{\"cmd\":\"go\",\"id\":1}", 0);
  p.proto.handleLine("nope", 0);
  p.proto.handleLine("{\"cmd\":\"x\\ny\",\"id\":2}", 0);
  for (const std::string& l : p.sink.lines) {
    TEST_ASSERT_TRUE(l.find('\n') == std::string::npos);
    JsonDocument d;
    TEST_ASSERT_TRUE(deserializeJson(d, l) == DeserializationError::Ok);
    TEST_ASSERT_TRUE(d.is<JsonObject>());
    TEST_ASSERT_TRUE(d["ev"].is<const char*>());
  }
}

void test_command_names_lists_what_was_registered() {
  P p;
  auto names = p.proto.commandNames();
  TEST_ASSERT_EQUAL_UINT(2, names.size());
  TEST_ASSERT_EQUAL_STRING("go", names[0].c_str());
  TEST_ASSERT_EQUAL_STRING("halt", names[1].c_str());
}

void test_json_match_rules() {
  auto m = [](const char* pat, const char* act) {
    JsonDocument p, a;
    deserializeJson(p, pat);
    deserializeJson(a, act);
    return jsonMatch(p.as<JsonVariantConst>(), a.as<JsonVariantConst>());
  };
  TEST_ASSERT_TRUE(m("{\"a\":1}", "{\"a\":1,\"b\":2}"));
  TEST_ASSERT_FALSE(m("{\"a\":1,\"c\":3}", "{\"a\":1,\"b\":2}"));
  TEST_ASSERT_TRUE(m("{\"a\":\"*\"}", "{\"a\":null}"));
  TEST_ASSERT_FALSE(m("{\"a\":\"*\"}", "{\"b\":1}"));
  TEST_ASSERT_TRUE(m("{\"a\":null}", "{\"a\":null}"));
  TEST_ASSERT_FALSE(m("{\"a\":null}", "{}"));
  TEST_ASSERT_FALSE(m("{\"a\":null}", "{\"a\":0}"));
  TEST_ASSERT_TRUE(m("{\"a\":1}", "{\"a\":1.015}"));
  TEST_ASSERT_FALSE(m("{\"a\":1}", "{\"a\":1.03}"));
  TEST_ASSERT_FALSE(m("{\"a\":1}", "{\"a\":true}"));
  TEST_ASSERT_FALSE(m("{\"a\":true}", "{\"a\":1}"));
  TEST_ASSERT_FALSE(m("{\"a\":\"x\"}", "{\"a\":\"y\"}"));
  TEST_ASSERT_TRUE(m("{\"a\":[1,2]}", "{\"a\":[1,2]}"));
  TEST_ASSERT_FALSE(m("{\"a\":[1,2]}", "{\"a\":[1,2,3]}"));
  TEST_ASSERT_FALSE(m("{\"a\":[]}", "{\"a\":[1]}"));
  TEST_ASSERT_TRUE(m("{\"a\":{\"b\":{\"c\":1}}}", "{\"a\":{\"b\":{\"c\":1,\"d\":2}}}"));
  TEST_ASSERT_FALSE(m("{\"a\":{\"b\":1}}", "{\"a\":5}"));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_line_buffer_splits_on_newline_and_ignores_cr_and_blank_lines);
  RUN_TEST(test_line_buffer_accepts_exactly_the_maximum);
  RUN_TEST(test_line_buffer_drops_an_overlong_line_whole_and_recovers);
  RUN_TEST(test_line_buffer_never_grows_without_a_newline);
  RUN_TEST(test_valid_command_runs_and_is_acked_with_its_id);
  RUN_TEST(test_id_zero_and_large_ids_are_fine);
  RUN_TEST(test_bad_json_is_refused_and_does_not_count_as_alive);
  RUN_TEST(test_missing_or_non_string_cmd);
  RUN_TEST(test_unknown_command);
  RUN_TEST(test_id_is_required_and_must_be_a_whole_number);
  RUN_TEST(test_id_optional_commands_always_run);
  RUN_TEST(test_err_reply_shape);
  RUN_TEST(test_ack_can_carry_extra_fields);
  RUN_TEST(test_overflow_reply);
  RUN_TEST(test_liveness_follows_well_formed_lines);
  RUN_TEST(test_droppable_events_are_dropped_when_the_sink_is_full_but_replies_are_not);
  RUN_TEST(test_an_oversized_event_is_dropped_not_truncated);
  RUN_TEST(test_every_output_line_is_one_json_object_without_newlines);
  RUN_TEST(test_command_names_lists_what_was_registered);
  RUN_TEST(test_json_match_rules);
  return UNITY_END();
}
