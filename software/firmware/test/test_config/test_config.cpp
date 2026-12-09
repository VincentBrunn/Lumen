// pm_config: defaults, validation, storage format, servo and encoder maths.
#include <unity.h>

#include <math.h>
#include <set>

#include "pm_config.h"

using namespace pm;

void setUp() {}
void tearDown() {}

static CfgErr setJson(Config& c, const char* key, const char* valueJson) {
  JsonDocument d;
  deserializeJson(d, valueJson);
  return configSet(c, key, d.as<JsonVariantConst>());
}

void test_defaults_are_wired_as_drawn() {
  Config c;
  TEST_ASSERT_FALSE(c.invEnable);
  TEST_ASSERT_FALSE(c.invAdvDir);
  TEST_ASSERT_FALSE(c.invRotDir);
  TEST_ASSERT_FALSE(c.invServo);
  TEST_ASSERT_FALSE(c.invAdvHome);
  TEST_ASSERT_FALSE(c.invRotHome);
  TEST_ASSERT_FALSE(c.invForce);
  TEST_ASSERT_FALSE(c.invDepth);
  TEST_ASSERT_EQUAL_UINT16(600, c.servoMinUs);
  TEST_ASSERT_EQUAL_UINT16(2400, c.servoMaxUs);
  TEST_ASSERT_EQUAL_UINT16(1500, c.servoStartUs);
  TEST_ASSERT_FALSE(c.servoInSet);
  TEST_ASSERT_FALSE(c.servoOutSet);
}

void test_every_listed_key_can_be_set() {
  for (size_t i = 0; i < CONFIG_KEY_COUNT; i++) {
    Config c;
    const char* key = CONFIG_KEYS[i];
    const bool isNumber = strstr(key, "Us") != nullptr;
    TEST_ASSERT_EQUAL_MESSAGE((int)CfgErr::Ok, (int)setJson(c, key, isNumber ? "1500" : "true"), key);
    TEST_ASSERT_TRUE_MESSAGE(c != Config() || !strcmp(key, "servo.startUs"), key);
  }
  TEST_ASSERT_EQUAL_UINT(13, CONFIG_KEY_COUNT);
}

void test_set_checks_key_and_type() {
  Config c;
  TEST_ASSERT_EQUAL((int)CfgErr::UnknownKey, (int)setJson(c, "invert.nope", "true"));
  TEST_ASSERT_EQUAL((int)CfgErr::UnknownKey, (int)setJson(c, "", "true"));
  TEST_ASSERT_EQUAL((int)CfgErr::BadType, (int)setJson(c, "invert.advDir", "1"));
  TEST_ASSERT_EQUAL((int)CfgErr::BadType, (int)setJson(c, "invert.advDir", "\"true\""));
  TEST_ASSERT_EQUAL((int)CfgErr::BadType, (int)setJson(c, "servo.minUs", "true"));
  TEST_ASSERT_EQUAL((int)CfgErr::BadType, (int)setJson(c, "servo.minUs", "\"900\""));
  TEST_ASSERT_EQUAL((int)CfgErr::BadType, (int)setJson(c, "servo.minUs", "900.5"));
  TEST_ASSERT_TRUE(c == Config());
}

void test_servo_limits_stay_inside_the_hard_envelope() {
  Config c;
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.minUs", "599"));
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.maxUs", "2401"));
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.startUs", "100"));
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.startUs", "99999"));
  TEST_ASSERT_EQUAL((int)CfgErr::Ok, (int)setJson(c, "servo.minUs", "600"));
  TEST_ASSERT_EQUAL((int)CfgErr::Ok, (int)setJson(c, "servo.maxUs", "2400"));
  TEST_ASSERT_EQUAL((int)CfgErr::Ok, (int)setJson(c, "servo.maxUs", "1000"));
  // min + 50 <= max
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.minUs", "951"));
  TEST_ASSERT_EQUAL((int)CfgErr::Ok, (int)setJson(c, "servo.minUs", "950"));
  TEST_ASSERT_EQUAL((int)CfgErr::OutOfRange, (int)setJson(c, "servo.maxUs", "999"));
  TEST_ASSERT_EQUAL_UINT16(950, c.servoMinUs);
  TEST_ASSERT_EQUAL_UINT16(1000, c.servoMaxUs);
}

void test_round_trip_through_storage_text() {
  Config c;
  c.invEnable = true;
  c.invRotDir = true;
  c.invDepth = true;
  c.servoMinUs = 910;
  c.servoMaxUs = 2010;
  c.servoStartUs = 1234;
  c.servoOutSet = true;
  bool ok = false;
  Config back = configDeserialize(configSerialize(c), &ok);
  TEST_ASSERT_TRUE(ok);
  TEST_ASSERT_TRUE(back == c);
}

void test_broken_or_missing_storage_gives_defaults() {
  bool ok = true;
  TEST_ASSERT_TRUE(configDeserialize("", &ok) == Config());
  TEST_ASSERT_FALSE(ok);
  TEST_ASSERT_TRUE(configDeserialize("{\"invert\":{\"advDir\":tr", &ok) == Config());
  TEST_ASSERT_FALSE(ok);
  TEST_ASSERT_TRUE(configDeserialize("[1,2]", &ok) == Config());
  TEST_ASSERT_FALSE(ok);
  TEST_ASSERT_TRUE(configDeserialize("42", &ok) == Config());
  TEST_ASSERT_FALSE(ok);
}

void test_bad_stored_values_fall_back_one_by_one() {
  bool ok = false;
  // advDir is valid; minUs is out of range; maxUs has the wrong type;
  // an unknown key is ignored.
  Config c = configDeserialize(
      "{\"v\":1,\"invert\":{\"advDir\":true,\"rotDir\":\"yes\",\"future\":true},"
      "\"servo\":{\"minUs\":100,\"maxUs\":\"big\",\"startUs\":1400}}",
      &ok);
  TEST_ASSERT_TRUE(ok);
  TEST_ASSERT_TRUE(c.invAdvDir);
  TEST_ASSERT_FALSE(c.invRotDir);
  TEST_ASSERT_EQUAL_UINT16(600, c.servoMinUs);
  TEST_ASSERT_EQUAL_UINT16(2400, c.servoMaxUs);
  TEST_ASSERT_EQUAL_UINT16(1400, c.servoStartUs);
}

void test_stored_limits_load_whatever_their_order() {
  // min above the default max would be refused if min were applied first.
  bool ok = false;
  Config c = configDeserialize("{\"servo\":{\"minUs\":2300,\"maxUs\":2400}}", &ok);
  TEST_ASSERT_TRUE(ok);
  TEST_ASSERT_EQUAL_UINT16(2300, c.servoMinUs);
  Config d = configDeserialize("{\"servo\":{\"maxUs\":700,\"minUs\":600}}", &ok);
  TEST_ASSERT_EQUAL_UINT16(700, d.servoMaxUs);
  // An impossible pair keeps the defaults for the one that does not fit.
  Config e = configDeserialize("{\"servo\":{\"maxUs\":700,\"minUs\":690}}", &ok);
  TEST_ASSERT_EQUAL_UINT16(700, e.servoMaxUs);
  TEST_ASSERT_EQUAL_UINT16(600, e.servoMinUs);
}

void test_servo_mapping_plain() {
  Config c;
  TEST_ASSERT_EQUAL_UINT16(1700, servoLogicalToPhys(c, 1700));
  TEST_ASSERT_EQUAL_UINT16(1700, servoPhysToLogical(c, 1700));
  c.servoMinUs = 900;
  c.servoMaxUs = 2000;
  TEST_ASSERT_EQUAL_UINT16(900, servoLogicalMin(c));
  TEST_ASSERT_EQUAL_UINT16(2000, servoLogicalMax(c));
  TEST_ASSERT_EQUAL_UINT16(900, servoClampLogical(c, 0));
  TEST_ASSERT_EQUAL_UINT16(2000, servoClampLogical(c, 99999));
  TEST_ASSERT_EQUAL_UINT16(1500, servoClampLogical(c, 1500));
}

void test_servo_mapping_inverted_mirrors_about_1500() {
  Config c;
  c.invServo = true;
  TEST_ASSERT_EQUAL_UINT16(1300, servoLogicalToPhys(c, 1700));
  TEST_ASSERT_EQUAL_UINT16(1700, servoPhysToLogical(c, 1300));
  TEST_ASSERT_EQUAL_UINT16(2400, servoLogicalToPhys(c, 600));
  c.servoMinUs = 900;   // physical
  c.servoMaxUs = 2000;  // physical
  // Physical 2000 is the "in" end now: logical 1000. Physical 900: logical 2100.
  TEST_ASSERT_EQUAL_UINT16(1000, servoLogicalMin(c));
  TEST_ASSERT_EQUAL_UINT16(2100, servoLogicalMax(c));
  for (int l = 0; l <= 3000; l += 7) {
    const uint16_t phys = servoLogicalToPhys(c, servoClampLogical(c, l));
    TEST_ASSERT_TRUE(phys >= 900 && phys <= 2000);
  }
}

void test_servo_never_leaves_hard_envelope_even_with_corrupt_limits() {
  Config c;
  c.servoMinUs = 0;      // not reachable through configSet, forced here
  c.servoMaxUs = 60000;
  for (int inv = 0; inv < 2; inv++) {
    c.invServo = inv == 1;
    for (int32_t l = -5000; l <= 70000; l += 97) {
      const uint16_t phys = servoLogicalToPhys(c, servoClampLogical(c, l));
      TEST_ASSERT_TRUE(phys >= 600 && phys <= 2400);
    }
  }
  c.servoMinUs = 2000;  // min above max: clamp collapses, still inside
  c.servoMaxUs = 1000;
  c.invServo = false;
  const uint16_t p = servoLogicalToPhys(c, servoClampLogical(c, 1234));
  TEST_ASSERT_TRUE(p >= 600 && p <= 2400);
  TEST_ASSERT_EQUAL_UINT16(600, servoClampHard(-5));
  TEST_ASSERT_EQUAL_UINT16(2400, servoClampHard(100000));
}

void test_unwrap12() {
  TEST_ASSERT_EQUAL_INT32(100, unwrap12(1000, 1100));
  TEST_ASSERT_EQUAL_INT32(-100, unwrap12(1100, 1000));
  TEST_ASSERT_EQUAL_INT32(16, unwrap12(4090, 10));
  TEST_ASSERT_EQUAL_INT32(-16, unwrap12(10, 4090));
  TEST_ASSERT_EQUAL_INT32(0, unwrap12(7, 7));
  TEST_ASSERT_EQUAL_INT32(2047, unwrap12(0, 2047));
  TEST_ASSERT_EQUAL_INT32(-2048, unwrap12(0, 2048));
}

void test_kinematics_from_the_wiring_sheet() {
  TEST_ASSERT_EQUAL_INT32(400, advMmToSteps(1.0));
  TEST_ASSERT_EQUAL_INT32(4000, advMmToSteps(10.0));
  TEST_ASSERT_EQUAL_INT32(60000, advMmToSteps(150.0));
  TEST_ASSERT_EQUAL_INT32(12800, rotDegToSteps(360.0));
  TEST_ASSERT_EQUAL_INT32(1600, rotDegToSteps(45.0));
  TEST_ASSERT_TRUE(fabs(advStepsToMm(400) - 1.0) < 1e-9);
  TEST_ASSERT_TRUE(fabs(rotStepsToDeg(12800) - 360.0) < 1e-9);
  TEST_ASSERT_TRUE(fabs(kin::ROT_STEPS_PER_DEG - 35.556) < 0.001);
}

void test_pin_table_is_the_wiring_sheet_and_nothing_forbidden() {
  const int expected[12] = {4, 5, 6, 7, 15, 16, 18, 8, 9, 12, 13, 14};
  const int forbidden[] = {0, 3, 45, 46, 19, 20, 43, 44, 35, 36, 37};
  std::set<int> seen;
  for (size_t i = 0; i < ASSIGNED_PIN_COUNT; i++) {
    TEST_ASSERT_EQUAL_INT(expected[i], ASSIGNED_PINS[i].gpio);
    seen.insert(ASSIGNED_PINS[i].gpio);
    for (int f : forbidden) TEST_ASSERT_TRUE(ASSIGNED_PINS[i].gpio != f);
  }
  TEST_ASSERT_EQUAL_UINT(12, seen.size());
  for (int f : forbidden) TEST_ASSERT_NULL(findPin(f));
  TEST_ASSERT_NULL(findPin(pins::LED_A));  // the LED pins are not "assigned"
  TEST_ASSERT_NULL(findPin(-1));
  TEST_ASSERT_NULL(findPin(999));
  TEST_ASSERT_EQUAL_STRING("DRV_EN", findPin(6)->net);
}

void test_only_safe_outputs_are_pulsable() {
  std::set<int> pulsable;
  for (size_t i = 0; i < ASSIGNED_PIN_COUNT; i++) {
    if (ASSIGNED_PINS[i].pulsable) {
      pulsable.insert(ASSIGNED_PINS[i].gpio);
      TEST_ASSERT_TRUE(ASSIGNED_PINS[i].dir == PinDir::Out);
    }
  }
  const std::set<int> want = {4, 5, 6, 7, 15, 13};
  TEST_ASSERT_TRUE(pulsable == want);
  TEST_ASSERT_FALSE(findPin(pins::SERVO_PWM)->pulsable);
}

void test_limits_match_the_task_spec() {
  TEST_ASSERT_TRUE(lim::ADV_MAX_MM_PER_CMD == 10.0);
  TEST_ASSERT_TRUE(lim::ADV_MAX_SPEED_MM_S == 5.0);
  TEST_ASSERT_TRUE(lim::ROT_MAX_DEG_PER_CMD == 45.0);
  TEST_ASSERT_TRUE(lim::ROT_MAX_SPEED_DEG_S == 30.0);
  TEST_ASSERT_TRUE(lim::SERVO_MAX_DEG_PER_CMD == 5.0);
  TEST_ASSERT_EQUAL_UINT16(600, lim::SERVO_HARD_MIN_US);
  TEST_ASSERT_EQUAL_UINT16(2400, lim::SERVO_HARD_MAX_US);
  TEST_ASSERT_EQUAL_UINT32(2000, lim::HEARTBEAT_MS);
  TEST_ASSERT_EQUAL_UINT32(30000, lim::IDLE_RELEASE_MS);
  TEST_ASSERT_TRUE(lim::ADV_DEFAULT_SPEED_MM_S <= lim::ADV_MAX_SPEED_MM_S);
  TEST_ASSERT_TRUE(lim::ROT_DEFAULT_SPEED_DEG_S <= lim::ROT_MAX_SPEED_DEG_S);
}

void test_memory_store() {
  MemoryStore s;
  std::string out;
  TEST_ASSERT_FALSE(s.load(out));
  TEST_ASSERT_TRUE(s.save("abc"));
  TEST_ASSERT_TRUE(s.load(out));
  TEST_ASSERT_EQUAL_STRING("abc", out.c_str());
  TEST_ASSERT_TRUE(s.clear());
  TEST_ASSERT_FALSE(s.load(out));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_defaults_are_wired_as_drawn);
  RUN_TEST(test_every_listed_key_can_be_set);
  RUN_TEST(test_set_checks_key_and_type);
  RUN_TEST(test_servo_limits_stay_inside_the_hard_envelope);
  RUN_TEST(test_round_trip_through_storage_text);
  RUN_TEST(test_broken_or_missing_storage_gives_defaults);
  RUN_TEST(test_bad_stored_values_fall_back_one_by_one);
  RUN_TEST(test_stored_limits_load_whatever_their_order);
  RUN_TEST(test_servo_mapping_plain);
  RUN_TEST(test_servo_mapping_inverted_mirrors_about_1500);
  RUN_TEST(test_servo_never_leaves_hard_envelope_even_with_corrupt_limits);
  RUN_TEST(test_unwrap12);
  RUN_TEST(test_kinematics_from_the_wiring_sheet);
  RUN_TEST(test_pin_table_is_the_wiring_sheet_and_nothing_forbidden);
  RUN_TEST(test_only_safe_outputs_are_pulsable);
  RUN_TEST(test_limits_match_the_task_spec);
  RUN_TEST(test_memory_store);
  return UNITY_END();
}
