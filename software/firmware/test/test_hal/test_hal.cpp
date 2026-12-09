// pm_hal: the polarity layer. These tests drive the real Hal base class
// through FakeHal's raw side, so they check the same translation code that
// runs on the board.
#include <unity.h>

#include "fake_hal.h"

using namespace pm;

void setUp() {}
void tearDown() {}

// ----------------------------------------------------------- drivers
void test_enable_line_is_active_low_by_default() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(false);
  TEST_ASSERT_TRUE(hal.enPinHigh);  // A4988 EN high = off
  TEST_ASSERT_FALSE(hal.driversEnabled());
  hal.driversEnable(true);
  TEST_ASSERT_FALSE(hal.enPinHigh);
  TEST_ASSERT_TRUE(hal.driversEnabled());
}

void test_invert_enable_flips_the_line() {
  Config cfg;
  cfg.invEnable = true;
  FakeHal hal(cfg);
  hal.driversEnable(false);
  TEST_ASSERT_FALSE(hal.enPinHigh);
  hal.driversEnable(true);
  TEST_ASSERT_TRUE(hal.enPinHigh);
}

void test_releasing_the_drivers_stops_step_generation() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Adv, 4000, 800, 8000));
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Rot, 1600, 500, 4000));
  hal.advance(100);
  TEST_ASSERT_TRUE(hal.axisMoving(Axis::Adv));
  hal.driversEnable(false);
  TEST_ASSERT_FALSE(hal.axisMoving(Axis::Adv));
  TEST_ASSERT_FALSE(hal.axisMoving(Axis::Rot));
  // Enabling again must not resume the old move.
  hal.driversEnable(true);
  hal.advance(1000);
  TEST_ASSERT_FALSE(hal.axisMoving(Axis::Adv));
  TEST_ASSERT_EQUAL_INT32(80, hal.axisPosition(Axis::Adv));
}

// ---------------------------------------------------------- steppers
void test_no_steps_while_the_drivers_are_off() {
  Config cfg;
  FakeHal hal(cfg);
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 400, 800, 8000));
  TEST_ASSERT_EQUAL_INT(0, hal.stepper[0].moves);
}

void test_toward_phantom_is_positive_raw_steps_by_default() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Adv, 400, 800, 8000));
  TEST_ASSERT_EQUAL_INT32(400, hal.stepper[0].lastMoveSteps);
  hal.advance(1000);
  TEST_ASSERT_EQUAL_INT32(400, hal.axisPosition(Axis::Adv));
}

void test_invert_adv_dir_flips_the_step_sign_but_not_the_reported_position() {
  Config cfg;
  cfg.invAdvDir = true;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Adv, 400, 800, 8000));
  TEST_ASSERT_EQUAL_INT32(-400, hal.stepper[0].lastMoveSteps);
  hal.advance(1000);
  TEST_ASSERT_EQUAL_INT32(400, hal.axisPosition(Axis::Adv));
  // The other axis is untouched by this flag.
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Rot, 100, 500, 4000));
  TEST_ASSERT_EQUAL_INT32(100, hal.stepper[1].lastMoveSteps);
}

void test_invert_rot_dir_flips_only_rotation() {
  Config cfg;
  cfg.invRotDir = true;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Rot, -320, 500, 4000));
  TEST_ASSERT_EQUAL_INT32(320, hal.stepper[1].lastMoveSteps);
  hal.advance(2000);
  TEST_ASSERT_EQUAL_INT32(-320, hal.axisPosition(Axis::Rot));
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Adv, 40, 800, 8000));
  TEST_ASSERT_EQUAL_INT32(40, hal.stepper[0].lastMoveSteps);
}

void test_speed_above_the_hard_cap_is_refused() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_EQUAL_UINT32(2000, Hal::axisMaxStepsPerSec(Axis::Adv));  // 5 mm/s
  TEST_ASSERT_EQUAL_UINT32(1067, Hal::axisMaxStepsPerSec(Axis::Rot));  // 30 deg/s
  TEST_ASSERT_TRUE(hal.axisMove(Axis::Adv, 10, 2000, 8000));
  hal.axisStop(Axis::Adv);
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 10, 2001, 8000));
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Rot, 10, 1068, 4000));
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 10, 0, 8000));
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 10, 800, 0));
}

void test_axis_stop_is_immediate_and_zero_resets_position() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  hal.axisMove(Axis::Adv, 4000, 1000, 8000);
  hal.advance(250);
  hal.axisStop(Axis::Adv);
  TEST_ASSERT_FALSE(hal.axisMoving(Axis::Adv));
  const int32_t p = hal.axisPosition(Axis::Adv);
  TEST_ASSERT_EQUAL_INT32(250, p);
  hal.advance(1000);
  TEST_ASSERT_EQUAL_INT32(p, hal.axisPosition(Axis::Adv));
  hal.axisZero(Axis::Adv);
  TEST_ASSERT_EQUAL_INT32(0, hal.axisPosition(Axis::Adv));
}

void test_a_refusing_driver_is_reported() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  hal.stepperFault[0] = true;
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 400, 800, 8000));
}

// -------------------------------------------------------------- home
void test_home_inputs_default_high_is_pressed() {
  Config cfg;
  FakeHal hal(cfg);
  TEST_ASSERT_FALSE(hal.advHomePressed());
  TEST_ASSERT_FALSE(hal.rotHomeActive());
  hal.levels[pins::ADV_HOME] = true;
  hal.levels[pins::ROT_HOME] = true;
  TEST_ASSERT_TRUE(hal.advHomePressed());
  TEST_ASSERT_TRUE(hal.rotHomeActive());
  TEST_ASSERT_TRUE(hal.advHomeRaw());
}

void test_home_inputs_inverted() {
  Config cfg;
  cfg.invAdvHome = true;
  FakeHal hal(cfg);
  TEST_ASSERT_TRUE(hal.advHomePressed());   // low now means pressed
  TEST_ASSERT_FALSE(hal.rotHomeActive());   // the other flag is separate
  hal.levels[pins::ADV_HOME] = true;
  TEST_ASSERT_FALSE(hal.advHomePressed());
  cfg.invRotHome = true;                    // the HAL sees live config changes
  TEST_ASSERT_TRUE(hal.rotHomeActive());
}

// ------------------------------------------------------------- servo
void test_servo_is_not_driven_until_the_first_write() {
  Config cfg;
  FakeHal hal(cfg);
  TEST_ASSERT_FALSE(hal.servoAttached());
  TEST_ASSERT_EQUAL_INT(0, hal.servoAttaches);
  TEST_ASSERT_EQUAL_UINT(0, hal.servoWrites.size());
  hal.servoWrite(1500);
  TEST_ASSERT_TRUE(hal.servoAttached());
  TEST_ASSERT_EQUAL_INT(1, hal.servoAttaches);
  TEST_ASSERT_EQUAL_UINT16(1500, hal.servoUs);
  hal.servoWrite(1510);
  TEST_ASSERT_EQUAL_INT(1, hal.servoAttaches);
  hal.servoRelease();
  TEST_ASSERT_FALSE(hal.servoAttached());
  TEST_ASSERT_EQUAL_INT(1, hal.servoDetaches);
  hal.servoRelease();
  TEST_ASSERT_EQUAL_INT(1, hal.servoDetaches);
}

void test_servo_write_is_clamped_to_configured_limits() {
  Config cfg;
  cfg.servoMinUs = 1000;
  cfg.servoMaxUs = 1800;
  FakeHal hal(cfg);
  TEST_ASSERT_EQUAL_UINT16(1800, hal.servoWrite(2300));
  TEST_ASSERT_EQUAL_UINT16(1800, hal.servoUs);
  TEST_ASSERT_EQUAL_UINT16(1000, hal.servoWrite(-50));
  TEST_ASSERT_EQUAL_UINT16(1000, hal.servoUs);
  TEST_ASSERT_EQUAL_UINT16(1000, hal.servoPhysUs());
}

void test_servo_inverted_mirrors_and_respects_physical_limits() {
  Config cfg;
  cfg.invServo = true;
  cfg.servoMinUs = 1000;
  cfg.servoMaxUs = 1800;
  FakeHal hal(cfg);
  // Logical 1600 ("a bit out") is physical 1400.
  TEST_ASSERT_EQUAL_UINT16(1600, hal.servoWrite(1600));
  TEST_ASSERT_EQUAL_UINT16(1400, hal.servoUs);
  // Asking for far out lands on the physical minimum.
  hal.servoWrite(99999);
  TEST_ASSERT_EQUAL_UINT16(1000, hal.servoUs);
  hal.servoWrite(-99999);
  TEST_ASSERT_EQUAL_UINT16(1800, hal.servoUs);
}

void test_servo_pulse_never_leaves_600_to_2400() {
  Config cfg;
  cfg.servoMinUs = 0;  // corrupt on purpose
  cfg.servoMaxUs = 65000;
  FakeHal hal(cfg);
  for (int inv = 0; inv < 2; inv++) {
    cfg.invServo = inv == 1;
    for (int32_t us = -3000; us < 70000; us += 131) hal.servoWrite(us);
  }
  TEST_ASSERT_TRUE(hal.servoWrites.size() > 100);
  for (uint16_t us : hal.servoWrites) TEST_ASSERT_TRUE(us >= 600 && us <= 2400);
}

// ------------------------------------------------------------- force
void test_force_sign() {
  Config cfg;
  FakeHal hal(cfg);
  hal.hxValue = 1234;
  TEST_ASSERT_TRUE(hal.forceReady());
  hal.forceRead();
  TEST_ASSERT_EQUAL_INT32(1234, hal.forceRaw());
  TEST_ASSERT_EQUAL_INT32(1234, hal.forceCounts());
  cfg.invForce = true;
  TEST_ASSERT_EQUAL_INT32(1234, hal.forceRaw());     // raw stays raw
  TEST_ASSERT_EQUAL_INT32(-1234, hal.forceCounts());
  TEST_ASSERT_EQUAL_INT32(-1, hal.forceSign());
}

void test_force_not_ready_means_no_read() {
  Config cfg;
  FakeHal hal(cfg);
  hal.hxReady = false;
  TEST_ASSERT_FALSE(hal.forceReady());
  hal.hxReady = true;
  TEST_ASSERT_TRUE(hal.forceReady());
  hal.forceRead();
  TEST_ASSERT_FALSE(hal.forceReady());  // next sample is 12.5 ms away
  hal.advance(13);
  TEST_ASSERT_TRUE(hal.forceReady());
}

// ------------------------------------------------------------- depth
void test_depth_accumulates_and_unwraps() {
  Config cfg;
  FakeHal hal(cfg);
  hal.asRaw = 4000;
  TEST_ASSERT_TRUE(hal.depthPoll().status == DepthStatus::Ok);
  TEST_ASSERT_EQUAL_INT32(0, hal.depthCounts());  // first reading is the origin
  hal.asRaw = 4090;
  hal.depthPoll();
  hal.asRaw = 50;  // crossed zero going up
  hal.depthPoll();
  TEST_ASSERT_EQUAL_INT32(146, hal.depthCounts());
  hal.asRaw = 4000;  // and back down
  hal.depthPoll();
  TEST_ASSERT_EQUAL_INT32(0, hal.depthCounts());
}

void test_depth_sign() {
  Config cfg;
  cfg.invDepth = true;
  FakeHal hal(cfg);
  hal.asRaw = 100;
  hal.depthPoll();
  hal.asRaw = 300;
  hal.depthPoll();
  TEST_ASSERT_EQUAL_INT32(-200, hal.depthCounts());
  cfg.invDepth = false;
  TEST_ASSERT_EQUAL_INT32(200, hal.depthCounts());
  hal.depthZero();
  TEST_ASSERT_EQUAL_INT32(0, hal.depthCounts());
}

void test_depth_does_not_jump_across_a_dropout() {
  Config cfg;
  FakeHal hal(cfg);
  hal.asRaw = 100;
  hal.depthPoll();
  hal.asRaw = 200;
  hal.depthPoll();
  hal.as5600Present = false;
  TEST_ASSERT_TRUE(hal.depthPoll().status == DepthStatus::Missing);
  hal.asRaw = 3000;  // moved while unplugged: unknowable, so not counted
  hal.as5600Present = true;
  hal.depthPoll();
  TEST_ASSERT_EQUAL_INT32(100, hal.depthCounts());
  hal.asRaw = 3010;
  hal.depthPoll();
  TEST_ASSERT_EQUAL_INT32(110, hal.depthCounts());
  hal.i2cStuck = true;
  TEST_ASSERT_TRUE(hal.depthPoll().status == DepthStatus::BusError);
}

// ------------------------------------------------------------- pulse
void test_pulse_only_on_pulsable_assigned_pins() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(false);
  const int bad[] = {16, 8, 9, 12, 14, 18, 0, 3, 19, 20, 43, 44, 45, 46, 35, 48, 38, 2, 63};
  for (int gpio : bad) {
    TEST_ASSERT_FALSE(hal.pulseBegin((uint8_t)gpio));
    TEST_ASSERT_EQUAL_INT(-1, hal.pulsePin());
  }
  TEST_ASSERT_EQUAL_INT(0, hal.pulseBegins);
  TEST_ASSERT_TRUE(hal.pulseBegin(pins::ADV_DIR));
  TEST_ASSERT_EQUAL_INT(pins::ADV_DIR, hal.pulsePin());
  TEST_ASSERT_FALSE(hal.pulseBegin(pins::ROT_DIR));  // one at a time
  hal.pulseWrite(true);
  TEST_ASSERT_TRUE(hal.pinLevel(pins::ADV_DIR));
  hal.pulseEnd();
  TEST_ASSERT_FALSE(hal.pinLevel(pins::ADV_DIR));
  TEST_ASSERT_EQUAL_INT(-1, hal.pulsePin());
  TEST_ASSERT_EQUAL_INT(1, hal.pulseEnds);
}

void test_pulse_is_refused_on_energised_drivers_and_blocks_moves() {
  Config cfg;
  FakeHal hal(cfg);
  hal.driversEnable(true);
  TEST_ASSERT_FALSE(hal.pulseBegin(pins::ADV_STEP));
  hal.driversEnable(false);
  TEST_ASSERT_TRUE(hal.pulseBegin(pins::ADV_STEP));
  hal.driversEnable(true);  // allowed, but...
  TEST_ASSERT_FALSE(hal.axisMove(Axis::Adv, 400, 800, 8000));  // ...no stepping
  hal.pulseEnd();
}

void test_pulsing_the_enable_line_ends_with_the_drivers_off() {
  for (int inv = 0; inv < 2; inv++) {
    Config cfg;
    cfg.invEnable = inv == 1;
    FakeHal hal(cfg);
    hal.driversEnable(false);
    const bool offLevel = hal.enPinHigh;
    TEST_ASSERT_TRUE(hal.pulseBegin(pins::DRV_EN));
    TEST_ASSERT_EQUAL(offLevel, hal.pinLevel(pins::DRV_EN));  // starts at "off"
    hal.driversEnable(true);  // ignored while the pin is being traced
    TEST_ASSERT_FALSE(hal.driversEnabled());
    hal.pulseWrite(!offLevel);
    hal.pulseEnd();
    TEST_ASSERT_EQUAL(offLevel, hal.pinLevel(pins::DRV_EN));
    TEST_ASSERT_EQUAL(offLevel, hal.enPinHigh);
    TEST_ASSERT_FALSE(hal.driversEnabled());
  }
}

void test_i2c_probe() {
  Config cfg;
  FakeHal hal(cfg);
  TEST_ASSERT_TRUE(hal.i2cProbe(0x36) == I2cProbe::Ack);
  TEST_ASSERT_TRUE(hal.i2cProbe(0x37) == I2cProbe::Nack);
  hal.as5600Present = false;
  TEST_ASSERT_TRUE(hal.i2cProbe(0x36) == I2cProbe::Nack);
  hal.i2cStuck = true;
  TEST_ASSERT_TRUE(hal.i2cProbe(0x36) == I2cProbe::BusError);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_enable_line_is_active_low_by_default);
  RUN_TEST(test_invert_enable_flips_the_line);
  RUN_TEST(test_releasing_the_drivers_stops_step_generation);
  RUN_TEST(test_no_steps_while_the_drivers_are_off);
  RUN_TEST(test_toward_phantom_is_positive_raw_steps_by_default);
  RUN_TEST(test_invert_adv_dir_flips_the_step_sign_but_not_the_reported_position);
  RUN_TEST(test_invert_rot_dir_flips_only_rotation);
  RUN_TEST(test_speed_above_the_hard_cap_is_refused);
  RUN_TEST(test_axis_stop_is_immediate_and_zero_resets_position);
  RUN_TEST(test_a_refusing_driver_is_reported);
  RUN_TEST(test_home_inputs_default_high_is_pressed);
  RUN_TEST(test_home_inputs_inverted);
  RUN_TEST(test_servo_is_not_driven_until_the_first_write);
  RUN_TEST(test_servo_write_is_clamped_to_configured_limits);
  RUN_TEST(test_servo_inverted_mirrors_and_respects_physical_limits);
  RUN_TEST(test_servo_pulse_never_leaves_600_to_2400);
  RUN_TEST(test_force_sign);
  RUN_TEST(test_force_not_ready_means_no_read);
  RUN_TEST(test_depth_accumulates_and_unwraps);
  RUN_TEST(test_depth_sign);
  RUN_TEST(test_depth_does_not_jump_across_a_dropout);
  RUN_TEST(test_pulse_only_on_pulsable_assigned_pins);
  RUN_TEST(test_pulse_is_refused_on_energised_drivers_and_blocks_moves);
  RUN_TEST(test_pulsing_the_enable_line_ends_with_the_drivers_off);
  RUN_TEST(test_i2c_probe);
  return UNITY_END();
}
