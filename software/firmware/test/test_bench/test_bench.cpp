// pm_bench: the "Firmware safety" list in docs/bench/firmware-safety.md,
// one group of tests per rule, on the fake board with a fake clock.
#include <unity.h>

#include <string>

#include "pm_testkit.h"

using namespace pm;

void setUp() {}
void tearDown() {}

static Rig* fresh() {
  Rig* r = new Rig();
  r->boot();
  r->run(100);
  r->clear();
  return r;
}

#define ADV(r, dir, mm) (r)->send(std::string("{\"cmd\":\"bench.adv\",\"id\":11,\"dir\":\"") + dir + "\",\"mm\":" + #mm + "}")
#define ROT(r, dir, deg) (r)->send(std::string("{\"cmd\":\"bench.rot\",\"id\":12,\"dir\":\"") + dir + "\",\"deg\":" + #deg + "}")

// ============================================================== boot
void test_boot_is_safe_drivers_off_servo_untouched_nothing_moving() {
  Rig r;
  r.boot();
  TEST_ASSERT_TRUE(r.hal.enPinHigh);            // EN high = A4988 off
  TEST_ASSERT_TRUE(r.hal.enWrites >= 1);        // stated, not assumed
  TEST_ASSERT_FALSE(r.hal.driversEnabled());
  TEST_ASSERT_EQUAL_INT(0, r.hal.servoAttaches);
  TEST_ASSERT_EQUAL_UINT(0, r.hal.servoWrites.size());
  TEST_ASSERT_EQUAL_INT(0, r.hal.stepper[0].moves);
  TEST_ASSERT_EQUAL_INT(0, r.hal.stepper[1].moves);
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"boot\",\"fw\":\"0.1.0\",\"proto\":1,\"mode\":\"bench\",\"reset\":\"poweron\"}"));
  // An hour with no host: still nothing.
  r.run(60000);
  TEST_ASSERT_TRUE(r.hal.enPinHigh);
  TEST_ASSERT_EQUAL_INT(0, r.hal.servoAttaches);
  TEST_ASSERT_EQUAL_INT(0, r.hal.stepper[0].moves + r.hal.stepper[1].moves);
  TEST_ASSERT_FALSE(r.bench.energised());
}

void test_boot_respects_stored_invert_enable() {
  Rig r;
  Config stored;
  stored.invEnable = true;
  r.store.save(configSerialize(stored));
  r.boot();
  TEST_ASSERT_FALSE(r.hal.enPinHigh);  // for this board, low is "off"
  TEST_ASSERT_FALSE(r.hal.driversEnabled());
  r.run(100);
  r.send("{\"cmd\":\"bench.enable\",\"id\":1,\"on\":true}");
  TEST_ASSERT_TRUE(r.hal.enPinHigh);
  r.send("{\"cmd\":\"stop\",\"id\":2}");
  TEST_ASSERT_FALSE(r.hal.enPinHigh);
}

void test_boot_with_corrupt_stored_config_uses_defaults() {
  Rig r;
  r.store.save("{\"invert\":{\"enable\":tru");
  r.boot();
  TEST_ASSERT_TRUE(r.cfg == Config());
  TEST_ASSERT_TRUE(r.hal.enPinHigh);
}

void test_boot_reports_the_reset_reason() {
  Rig r;
  r.hal.reset = "brownout";
  r.boot();
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"boot\",\"reset\":\"brownout\"}"));
  r.send("{\"cmd\":\"hello\",\"id\":1}");
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"hello\",\"id\":1,\"reset\":\"brownout\"}"));
}

// ===================================================== bounded moves
void test_advance_is_bounded_per_command() {
  Rig* r = fresh();
  ADV(r, "toward", 10.01);
  ADV(r, "toward", 150);
  ADV(r, "away", 11);
  ADV(r, "toward", 0);
  ADV(r, "toward", -5);
  TEST_ASSERT_EQUAL_INT(5, r->count("{\"ev\":\"err\",\"code\":\"out_of_range\"}"));
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);  // a refused move never energises
  ADV(r, "toward", 10);
  r->run(10);
  TEST_ASSERT_EQUAL_INT(1, r->hal.stepper[0].moves);
  TEST_ASSERT_EQUAL_INT32(4000, r->hal.stepper[0].lastMoveSteps);  // 10 mm x 400
  delete r;
}

void test_advance_speed_is_capped_and_has_acceleration() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.adv\",\"id\":1,\"dir\":\"toward\",\"mm\":1,\"speed\":5.01}");
  r->send("{\"cmd\":\"bench.adv\",\"id\":2,\"dir\":\"toward\",\"mm\":1,\"speed\":500}");
  TEST_ASSERT_EQUAL_INT(2, r->count("{\"ev\":\"err\",\"code\":\"out_of_range\"}"));
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  r->send("{\"cmd\":\"bench.adv\",\"id\":3,\"dir\":\"toward\",\"mm\":1,\"speed\":5}");
  r->run(10);
  TEST_ASSERT_EQUAL_UINT32(2000, r->hal.stepper[0].sps);  // 5 mm/s
  TEST_ASSERT_EQUAL_UINT32(8000, r->hal.stepper[0].lastAccel);  // 20 mm/s^2
  r->runAlive(1000);
  r->send("{\"cmd\":\"bench.adv\",\"id\":4,\"dir\":\"toward\",\"mm\":1}");
  r->run(10);
  TEST_ASSERT_EQUAL_UINT32(800, r->hal.stepper[0].sps);  // default 2 mm/s
  delete r;
}

void test_rotation_is_bounded_per_command_and_capped_in_speed() {
  Rig* r = fresh();
  ROT(r, "plus", 45.5);
  ROT(r, "minus", 360);
  ROT(r, "plus", 0);
  r->send("{\"cmd\":\"bench.rot\",\"id\":1,\"dir\":\"plus\",\"deg\":5,\"speed\":30.5}");
  TEST_ASSERT_EQUAL_INT(4, r->count("{\"ev\":\"err\",\"code\":\"out_of_range\"}"));
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[1].moves);
  r->send("{\"cmd\":\"bench.rot\",\"id\":2,\"dir\":\"plus\",\"deg\":45,\"speed\":30}");
  r->run(10);
  TEST_ASSERT_EQUAL_INT32(1600, r->hal.stepper[1].lastMoveSteps);  // 45 deg x 35.556
  TEST_ASSERT_EQUAL_UINT32(1067, r->hal.stepper[1].sps);           // 30 deg/s
  TEST_ASSERT_TRUE(r->hal.stepper[1].lastAccel > 0);
  TEST_ASSERT_TRUE(r->hal.stepper[1].sps <= Hal::axisMaxStepsPerSec(Axis::Rot));
  delete r;
}

void test_move_waits_for_the_enable_settle_time() {
  Rig* r = fresh();
  ADV(r, "toward", 1);
  TEST_ASSERT_FALSE(r->hal.enPinHigh);                // energised at once
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);  // but no step yet
  r->run(4);
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  r->run(2);
  TEST_ASSERT_EQUAL_INT(1, r->hal.stepper[0].moves);
  delete r;
}

void test_move_reports_done_with_the_distance() {
  Rig* r = fresh();
  ADV(r, "away", 2.5);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"ack\",\"id\":11,\"ok\":true}"));
  r->run(1900);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":11,\"what\":\"adv\",\"moved\":-2.5}"));
  TEST_ASSERT_EQUAL_INT(1, r->count("{\"ev\":\"done\"}"));
  TEST_ASSERT_FALSE(r->bench.anyMotion());
  TEST_ASSERT_TRUE(r->hal.driversEnabled());  // holds position until idle or stop
  delete r;
}

void test_only_one_motion_at_a_time_never_queued() {
  Rig* r = fresh();
  ADV(r, "toward", 5);
  ROT(r, "plus", 5);
  ADV(r, "away", 1);
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":3}");
  r->send("{\"cmd\":\"bench.servo\",\"id\":4,\"dir\":\"out\",\"deg\":1}");
  TEST_ASSERT_EQUAL_INT(3, r->count("{\"ev\":\"err\",\"code\":\"busy\"}"));
  r->runAlive(4000);
  TEST_ASSERT_EQUAL_INT(1, r->hal.stepper[0].moves);  // nothing was queued
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[1].moves);
  TEST_ASSERT_EQUAL_INT32(2000, r->hal.stepper[0].target);
  delete r;
}

void test_stepper_driver_fault_is_reported_and_clears_the_move() {
  Rig* r = fresh();
  r->hal.stepperFault[0] = true;
  ADV(r, "toward", 1);
  r->run(20);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"error\",\"id\":11,\"code\":\"stepper_fault\",\"what\":\"adv\"}"));
  TEST_ASSERT_FALSE(r->bench.anyMotion());
  delete r;
}

void test_rotation_wind_guard() {
  Rig* r = fresh();
  for (int i = 0; i < 8; i++) {
    r->send("{\"cmd\":\"bench.rot\",\"id\":1,\"dir\":\"minus\",\"deg\":45,\"speed\":30}");
    r->runAlive(1700);
  }
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"err\"}"));
  TEST_ASSERT_EQUAL_INT32(-12800, r->hal.axisPosition(Axis::Rot));
  r->send("{\"cmd\":\"bench.rot\",\"id\":2,\"dir\":\"minus\",\"deg\":10.5}");
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"id\":2,\"code\":\"wind_limit\"}"));
  r->send("{\"cmd\":\"bench.rot\",\"id\":3,\"dir\":\"minus\",\"deg\":10}");  // 370 exactly is allowed
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"ack\",\"id\":3}"));
  delete r;
}

// ============================================================== stop
void test_stop_is_immediate_and_de_energises_everything() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  ADV(r, "toward", 10);
  r->run(300);
  TEST_ASSERT_TRUE(r->hal.stepper[0].moving);
  const int32_t before = r->hal.axisPosition(Axis::Adv);
  r->clear();
  r->proto.handleLine("{\"cmd\":\"stop\",\"id\":5}", r->hal.nowMs());
  // No loop pass, no time: the handler itself has already done all of it.
  TEST_ASSERT_FALSE(r->hal.stepper[0].moving);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  TEST_ASSERT_FALSE(r->hal.driversEnabled());
  TEST_ASSERT_FALSE(r->hal.servoAttachedRaw);
  TEST_ASSERT_EQUAL_INT32(before, r->hal.axisPosition(Axis::Adv));
  const int stopped = r->find("{\"ev\":\"stopped\",\"id\":11,\"reason\":\"stop\",\"what\":\"adv\"}");
  const int ack = r->find("{\"ev\":\"ack\",\"id\":5,\"ok\":true}");
  TEST_ASSERT_TRUE(stopped >= 0 && ack > stopped);
  r->run(3000);
  TEST_ASSERT_EQUAL_INT32(before, r->hal.axisPosition(Axis::Adv));
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"done\"}"));
  delete r;
}

void test_stop_during_the_enable_settle_time_cancels_the_move() {
  Rig* r = fresh();
  ADV(r, "toward", 1);
  r->run(2);
  r->send("{\"cmd\":\"stop\",\"id\":5}");
  r->runAlive(500);
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"id\":11,\"what\":\"adv\",\"moved\":0}"));
  delete r;
}

void test_stop_runs_without_an_id_with_a_bad_id_and_with_extra_fields() {
  const char* lines[] = {
      "{\"cmd\":\"stop\"}",
      "{\"cmd\":\"stop\",\"id\":\"x\"}",
      "{\"cmd\":\"stop\",\"id\":-4,\"why\":[1,2,3]}",
  };
  for (const char* line : lines) {
    Rig* r = fresh();
    ROT(r, "plus", 45);
    r->run(200);
    r->send(line);
    TEST_ASSERT_FALSE_MESSAGE(r->hal.stepper[1].moving, line);
    TEST_ASSERT_TRUE_MESSAGE(r->hal.enPinHigh, line);
    TEST_ASSERT_TRUE_MESSAGE(r->has("{\"ev\":\"ack\",\"id\":null,\"ok\":true}"), line);
    delete r;
  }
}

void test_stop_respects_invert_enable() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.enable\",\"value\":true}");
  TEST_ASSERT_FALSE(r->hal.enPinHigh);  // off, new polarity
  ADV(r, "toward", 5);
  r->run(100);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);   // energised = high on this board
  r->send("{\"cmd\":\"stop\",\"id\":2}");
  TEST_ASSERT_FALSE(r->hal.enPinHigh);
  delete r;
}

// ========================================================= heartbeat
void test_motion_stops_when_the_host_goes_silent() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.adv\",\"id\":1,\"dir\":\"toward\",\"mm\":10,\"speed\":1}");
  r->run(1999);
  TEST_ASSERT_TRUE(r->hal.stepper[0].moving);
  TEST_ASSERT_FALSE(r->hal.enPinHigh);
  r->run(3);
  TEST_ASSERT_FALSE(r->hal.stepper[0].moving);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"id\":1,\"reason\":\"heartbeat\",\"what\":\"adv\"}"));
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"released\",\"reason\":\"heartbeat\"}"));
  r->run(10000);
  TEST_ASSERT_EQUAL_INT(1, r->count("{\"ev\":\"released\"}"));  // said once
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"done\"}"));
  delete r;
}

void test_any_valid_line_keeps_the_link_alive() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.adv\",\"id\":1,\"dir\":\"toward\",\"mm\":10,\"speed\":1}");
  for (int i = 0; i < 6; i++) {
    r->run(1900);
    r->send("{\"cmd\":\"ping\",\"id\":2}");
  }
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"stopped\"}"));
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":1,\"what\":\"adv\",\"moved\":10}"));
  delete r;
}

void test_garbage_does_not_keep_the_link_alive() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.adv\",\"id\":1,\"dir\":\"toward\",\"mm\":10,\"speed\":1}");
  for (int i = 0; i < 4; i++) {
    r->run(600);
    r->sendBytes("noise noise noise\n");
  }
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"reason\":\"heartbeat\"}"));
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  delete r;
}

void test_heartbeat_also_releases_a_holding_servo_and_idle_drivers() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  r->send("{\"cmd\":\"bench.enable\",\"id\":2,\"on\":true}");
  r->run(2100);
  TEST_ASSERT_FALSE(r->hal.servoAttachedRaw);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"released\",\"reason\":\"heartbeat\"}"));
  delete r;
}

void test_heartbeat_stops_the_stream_and_a_pulse() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.watch\",\"id\":1,\"on\":true}");
  r->send("{\"cmd\":\"bench.debug\",\"id\":2,\"on\":true}");
  r->send("{\"cmd\":\"bench.pulse\",\"id\":3,\"gpio\":4,\"on\":true}");
  r->run(2100);
  TEST_ASSERT_EQUAL_INT(-1, r->hal.pulsePin());
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"id\":3,\"reason\":\"heartbeat\",\"what\":\"pulse\"}"));
  r->clear();
  r->run(2000);
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"io\"}"));
  delete r;
}

void test_motion_works_again_after_a_heartbeat_stop() {
  Rig* r = fresh();
  ADV(r, "toward", 5);
  r->run(2100);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"reason\":\"heartbeat\"}"));
  r->clear();
  ADV(r, "toward", 1);
  r->run(1000);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"what\":\"adv\",\"moved\":1}"));
  delete r;
}

// ======================================================== home guard
void test_never_toward_home_while_home_reads_pressed() {
  Rig* r = fresh();
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(20);
  ADV(r, "away", 1);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"id\":11,\"code\":\"home_pressed\"}"));
  r->run(100);
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  delete r;
}

void test_a_broken_home_wire_reads_pressed_and_blocks_the_same_way() {
  // NC switch to ground with a pull-up: an open circuit is HIGH = "pressed".
  Rig* r = fresh();
  r->hal.levels[pins::ADV_HOME] = true;
  ADV(r, "away", 0.5);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"code\":\"home_pressed\"}"));
  delete r;
}

void test_move_away_stops_within_one_loop_pass_of_the_switch_tripping() {
  Rig* r = fresh();
  ADV(r, "away", 10);
  r->run(500);
  TEST_ASSERT_TRUE(r->hal.stepper[0].moving);
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(1);
  TEST_ASSERT_FALSE(r->hal.stepper[0].moving);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"id\":11,\"reason\":\"home\",\"what\":\"adv\"}"));
  const int32_t at = r->hal.axisPosition(Axis::Adv);
  r->runAlive(3000);
  TEST_ASSERT_EQUAL_INT32(at, r->hal.axisPosition(Axis::Adv));
  delete r;
}

void test_move_toward_phantom_also_stops_on_a_new_press() {
  // The motor direction may not be verified yet.
  Rig* r = fresh();
  ADV(r, "toward", 10);
  r->run(500);
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(1);
  TEST_ASSERT_FALSE(r->hal.stepper[0].moving);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"reason\":\"home\"}"));
  delete r;
}

void test_leaving_the_switch_toward_the_phantom_is_allowed() {
  Rig* r = fresh();
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(20);
  ADV(r, "toward", 2);
  r->run(300);
  TEST_ASSERT_TRUE(r->hal.stepper[0].moving);
  r->hal.levels[pins::ADV_HOME] = false;  // cleared the lever
  r->run(1200);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"what\":\"adv\",\"moved\":2}"));
  delete r;
}

void test_home_pressed_during_the_settle_time_cancels_a_move_away() {
  Rig* r = fresh();
  ADV(r, "away", 1);
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(50);
  TEST_ASSERT_EQUAL_INT(0, r->hal.stepper[0].moves);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"reason\":\"home\",\"moved\":0}"));
  delete r;
}

void test_home_guard_follows_invert_adv_home() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.advHome\",\"value\":true}");
  // Low now means pressed.
  ADV(r, "away", 1);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"code\":\"home_pressed\"}"));
  r->hal.levels[pins::ADV_HOME] = true;  // released, for this polarity
  r->run(20);
  r->clear();
  ADV(r, "away", 10);
  r->run(400);
  TEST_ASSERT_TRUE(r->hal.stepper[0].moving);
  r->hal.levels[pins::ADV_HOME] = false;  // pressed
  r->run(1);
  TEST_ASSERT_FALSE(r->hal.stepper[0].moving);
  delete r;
}

void test_home_guard_is_about_the_machine_not_the_motor_sign() {
  // With invert.advDir set, "away" drives positive raw steps. The guard must
  // still refuse "away", not "toward".
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.advDir\",\"value\":true}");
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(20);
  ADV(r, "away", 1);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"code\":\"home_pressed\"}"));
  r->clear();
  ADV(r, "toward", 1);
  r->run(1000);
  TEST_ASSERT_EQUAL_INT32(-400, r->hal.stepper[0].lastMoveSteps);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"what\":\"adv\",\"moved\":1}"));
  delete r;
}

void test_rotation_is_not_blocked_by_the_home_inputs() {
  Rig* r = fresh();
  r->hal.levels[pins::ADV_HOME] = true;
  r->hal.levels[pins::ROT_HOME] = true;
  r->run(20);
  ROT(r, "minus", 9);
  r->run(1000);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"what\":\"rot\",\"moved\":-9}"));
  delete r;
}

// ====================================================== idle release
void test_drivers_release_after_30_s_idle() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.enable\",\"id\":1,\"on\":true}");
  r->runAlive(29900);
  TEST_ASSERT_FALSE(r->hal.enPinHigh);
  r->runAlive(200);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  TEST_ASSERT_FALSE(r->hal.driversEnabled());
  TEST_ASSERT_EQUAL_INT(1, r->count("{\"ev\":\"released\",\"reason\":\"idle\"}"));
  delete r;
}

void test_idle_timer_starts_when_the_last_move_ends() {
  Rig* r = fresh();
  ADV(r, "toward", 10);  // 5 s at 2 mm/s
  r->runAlive(5100);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\"}"));
  r->runAlive(29800);    // 30 s after the command, but not after the move
  TEST_ASSERT_FALSE(r->hal.enPinHigh);
  r->runAlive(300);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);
  delete r;
}

void test_idle_release_also_lets_go_of_the_servo() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  r->runAlive(30100);
  TEST_ASSERT_FALSE(r->hal.servoAttachedRaw);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"released\",\"reason\":\"idle\"}"));
  delete r;
}

// ============================================================= servo
void test_servo_needs_an_explicit_attach() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo\",\"id\":1,\"dir\":\"out\",\"deg\":1}");
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"id\":1,\"code\":\"not_attached\"}"));
  r->run(500);
  TEST_ASSERT_EQUAL_INT(0, r->hal.servoAttaches);
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":2}");
  TEST_ASSERT_EQUAL_INT(1, r->hal.servoAttaches);
  TEST_ASSERT_EQUAL_UINT16(1500, r->hal.servoUs);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"ack\",\"id\":2,\"us\":1500}"));
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":3}");  // again: no jump, no re-attach
  TEST_ASSERT_EQUAL_INT(1, r->hal.servoAttaches);
  TEST_ASSERT_EQUAL_UINT(1, r->hal.servoWrites.size());
  delete r;
}

void test_servo_step_is_bounded_to_5_degrees() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  r->send("{\"cmd\":\"bench.servo\",\"id\":2,\"dir\":\"out\",\"deg\":5.1}");
  r->send("{\"cmd\":\"bench.servo\",\"id\":3,\"dir\":\"in\",\"deg\":90}");
  TEST_ASSERT_EQUAL_INT(2, r->count("{\"ev\":\"err\",\"code\":\"out_of_range\"}"));
  r->send("{\"cmd\":\"bench.servo\",\"id\":4,\"dir\":\"out\",\"deg\":5}");
  r->run(1000);
  TEST_ASSERT_EQUAL_UINT16(1550, r->hal.servoUs);  // 5 deg x 10 us/deg, not more
  delete r;
}

void test_servo_is_slew_limited() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  r->hal.servoWrites.clear();
  r->send("{\"cmd\":\"bench.servo\",\"id\":2,\"dir\":\"out\",\"deg\":5}");
  r->run(50);
  TEST_ASSERT_TRUE(r->hal.servoUs <= 1516);  // 300 us/s x 0.05 s = 15 us
  TEST_ASSERT_TRUE(r->hal.servoUs >= 1510);
  r->run(50);
  TEST_ASSERT_TRUE(r->hal.servoUs <= 1531);
  r->run(100);
  TEST_ASSERT_EQUAL_UINT16(1550, r->hal.servoUs);
  // No single write jumps more than a couple of microseconds.
  uint16_t prev = 1500;
  for (uint16_t us : r->hal.servoWrites) {
    TEST_ASSERT_TRUE(us >= prev && us - prev <= 2);
    prev = us;
  }
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":2,\"what\":\"servo\",\"us\":1550}"));
  delete r;
}

void test_servo_never_leaves_limits_or_envelope_under_a_long_random_walk() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"servo.minUs\",\"value\":1300}");
  r->send("{\"cmd\":\"cfg.set\",\"id\":2,\"key\":\"servo.maxUs\",\"value\":1650}");
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":3}");
  uint32_t seed = 12345;
  for (int i = 0; i < 400; i++) {
    seed = seed * 1664525u + 1013904223u;
    const bool out = (seed >> 16) & 1;
    const int deg = 1 + (int)((seed >> 20) % 5);
    r->send(std::string("{\"cmd\":\"bench.servo\",\"id\":9,\"dir\":\"") + (out ? "out" : "in") +
            "\",\"deg\":" + std::to_string(deg) + "}");
    r->run(250);
    if (i == 200) r->send("{\"cmd\":\"cfg.set\",\"id\":4,\"key\":\"invert.servo\",\"value\":true}");
    if (i == 200) r->send("{\"cmd\":\"bench.servo.attach\",\"id\":5}");
  }
  TEST_ASSERT_TRUE(r->hal.servoWrites.size() > 500);
  for (uint16_t us : r->hal.servoWrites) {
    TEST_ASSERT_TRUE(us >= 1300 && us <= 1650);
  }
  TEST_ASSERT_TRUE(r->count("{\"ev\":\"err\",\"code\":\"servo_limit\"}") > 0);
  delete r;
}

void test_servo_attach_clamps_the_start_into_the_limits() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"servo.minUs\",\"value\":1600}");
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":2}");  // start 1500 is below the limit
  TEST_ASSERT_EQUAL_UINT16(1600, r->hal.servoUs);
  delete r;
}

void test_servo_mark_and_inversion() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.servo\",\"value\":true}");
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":2}");
  r->send("{\"cmd\":\"bench.servo\",\"id\":3,\"dir\":\"out\",\"deg\":5}");
  r->run(300);
  TEST_ASSERT_EQUAL_UINT16(1450, r->hal.servoUs);  // out = shorter pulse here
  r->send("{\"cmd\":\"bench.servo.mark\",\"id\":4,\"limit\":\"out\"}");
  TEST_ASSERT_EQUAL_UINT16(1450, r->cfg.servoMinUs);
  TEST_ASSERT_TRUE(r->cfg.servoOutSet);
  TEST_ASSERT_FALSE(r->cfg.servoInSet);
  r->send("{\"cmd\":\"bench.servo\",\"id\":5,\"dir\":\"in\",\"deg\":5}");
  r->run(300);
  r->send("{\"cmd\":\"bench.servo\",\"id\":6,\"dir\":\"in\",\"deg\":5}");
  r->run(300);
  TEST_ASSERT_EQUAL_UINT16(1550, r->hal.servoUs);
  r->send("{\"cmd\":\"bench.servo.mark\",\"id\":7,\"limit\":\"in\"}");
  TEST_ASSERT_EQUAL_UINT16(1550, r->cfg.servoMaxUs);
  TEST_ASSERT_TRUE(r->cfg.servoInSet);
  delete r;
}

void test_stop_freezes_the_servo_and_stops_the_pulses() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":1}");
  r->send("{\"cmd\":\"bench.servo\",\"id\":2,\"dir\":\"out\",\"deg\":5}");
  r->run(60);
  const size_t writes = r->hal.servoWrites.size();
  r->send("{\"cmd\":\"stop\",\"id\":3}");
  TEST_ASSERT_FALSE(r->hal.servoAttachedRaw);
  r->runAlive(1000);
  TEST_ASSERT_EQUAL_UINT(writes, r->hal.servoWrites.size());  // not one more pulse change
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"stopped\",\"id\":2,\"reason\":\"stop\",\"what\":\"servo\"}"));
  // Attaching again resumes from where it was frozen, with no jump back.
  const uint16_t frozen = r->hal.servoUs;
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":4}");
  TEST_ASSERT_TRUE(r->hal.servoUs >= frozen - 1 && r->hal.servoUs <= frozen + 1);
  delete r;
}

// =========================================================== sensors
void test_missing_hx711_is_reported_once_and_never_blocks() {
  Rig r;
  r.hal.hxReady = false;
  r.boot();
  r.run(5000);
  TEST_ASSERT_EQUAL_INT(1, r.count("{\"ev\":\"error\",\"part\":\"force\",\"code\":\"hx711_not_ready\"}"));
  TEST_ASSERT_EQUAL_INT(0, r.hal.hxReads);  // never read without "ready"
  // The loop is alive: commands still work and motion still completes.
  r.send("{\"cmd\":\"bench.adv\",\"id\":1,\"dir\":\"toward\",\"mm\":1}");
  r.run(1000);
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"done\",\"id\":1}"));
  r.send("{\"cmd\":\"bench.tare\",\"id\":2}");
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"err\",\"id\":2,\"code\":\"not_ready\"}"));
  r.hal.hxReady = true;
  r.run(50);
  TEST_ASSERT_EQUAL_INT(1, r.count("{\"ev\":\"recovered\",\"part\":\"force\"}"));
}

void test_hx711_dying_mid_tare_times_out() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.tare\",\"id\":1}");
  r->run(50);
  r->hal.hxReady = false;
  r->run(1600);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"error\",\"id\":1,\"code\":\"tare_timeout\"}"));
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"tare\"}"));
  r->hal.hxReady = true;
  r->run(100);
  r->send("{\"cmd\":\"bench.tare\",\"id\":2}");
  r->run(400);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"tare\",\"id\":2,\"n\":16}"));
  delete r;
}

void test_force_noise_and_sample_rate() {
  Rig* r = fresh();
  r->run(1500);
  JsonDocument io = r->read();
  TEST_ASSERT_EQUAL_INT(0, io["force"]["noise"].as<int>());
  TEST_ASSERT_INT_WITHIN(4, 77, io["force"]["sps"].as<int>());  // the fake ticks every 13 ms
  for (int i = 0; i < 16; i++) {
    r->hal.hxValue = 84000 + (i % 2 ? 40 : -25);
    r->run(13);
  }
  io = r->read();
  TEST_ASSERT_EQUAL_INT(65, io["force"]["noise"].as<int>());
  delete r;
}

void test_missing_as5600_is_reported_once_and_polled_slowly() {
  Rig r;
  r.hal.as5600Present = false;
  r.boot();
  r.run(5000);
  TEST_ASSERT_EQUAL_INT(1, r.count("{\"ev\":\"error\",\"part\":\"depth\",\"code\":\"as5600_missing\"}"));
  // Each failed read can cost an I2C timeout, so they must be rare.
  TEST_ASSERT_TRUE(r.hal.depthReads <= 11);
  r.send("{\"cmd\":\"bench.rot\",\"id\":1,\"dir\":\"plus\",\"deg\":9}");
  r.run(1000);
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"done\",\"id\":1}"));
}

void test_stuck_i2c_bus_is_reported_and_scan_gives_up_early() {
  Rig r;
  r.hal.i2cStuck = true;
  r.boot();
  r.run(1000);
  TEST_ASSERT_EQUAL_INT(1, r.count("{\"ev\":\"error\",\"part\":\"depth\",\"code\":\"i2c_bus\"}"));
  r.send("{\"cmd\":\"bench.i2c.scan\",\"id\":1}");
  r.run(10);
  TEST_ASSERT_TRUE(r.has("{\"ev\":\"i2c\",\"id\":1,\"bus\":\"stuck\",\"found\":[]}"));
  TEST_ASSERT_EQUAL_INT(2, r.hal.i2cProbes);  // two timeouts, not 112
}

void test_i2c_scan_is_spread_over_loop_passes_and_pauses_depth_polling() {
  Rig* r = fresh();
  r->hal.extraI2c.push_back(0x48);
  const int readsBefore = r->hal.depthReads;
  r->send("{\"cmd\":\"bench.i2c.scan\",\"id\":1}");
  TEST_ASSERT_TRUE(r->hal.i2cProbes <= 4);  // a few per pass, never all at once
  r->send("{\"cmd\":\"bench.i2c.scan\",\"id\":2}");
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"id\":2,\"code\":\"busy\"}"));
  // 112 addresses at 4 per pass is 28 passes; two have run already.
  r->run(20);
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"i2c\"}"));
  TEST_ASSERT_EQUAL_INT(readsBefore, r->hal.depthReads);
  r->run(10);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"i2c\",\"id\":1,\"bus\":\"ok\",\"found\":[54,72]}"));
  TEST_ASSERT_EQUAL_INT(112, r->hal.i2cProbes);  // 0x08..0x77
  r->run(100);
  TEST_ASSERT_TRUE(r->hal.depthReads > readsBefore);
  delete r;
}

void test_home_counter_debounces() {
  Rig* r = fresh();
  for (int i = 0; i < 6; i++) {  // 2 ms of chatter
    r->hal.levels[pins::ADV_HOME] = (i % 2) == 0;
    r->run(1);
  }
  r->hal.levels[pins::ADV_HOME] = true;
  r->run(20);
  r->hal.levels[pins::ADV_HOME] = false;
  r->run(20);
  JsonDocument io = r->read();
  TEST_ASSERT_EQUAL_INT(1, io["advHome"]["n"].as<int>());
  delete r;
}

// ============================================================ config
void test_config_persists_only_after_save() {
  Rig a;
  a.boot();
  a.run(100);
  a.send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.rotDir\",\"value\":true}");
  TEST_ASSERT_FALSE(a.store.has);
  Rig b;
  b.store = a.store;
  b.boot();
  TEST_ASSERT_FALSE(b.cfg.invRotDir);  // a power cut before save loses it
  a.send("{\"cmd\":\"cfg.save\",\"id\":2}");
  TEST_ASSERT_TRUE(a.has("{\"ev\":\"cfg\",\"id\":2,\"saved\":true}"));
  Rig c;
  c.store = a.store;
  c.boot();
  TEST_ASSERT_TRUE(c.cfg.invRotDir);
  c.send("{\"cmd\":\"cfg.get\",\"id\":1}");
  TEST_ASSERT_TRUE(c.has("{\"ev\":\"cfg\",\"saved\":true,\"cfg\":{\"invert\":{\"rotDir\":true}}}"));
  // And the flip is live: theta plus now drives negative raw steps.
  c.send("{\"cmd\":\"bench.rot\",\"id\":2,\"dir\":\"plus\",\"deg\":9}");
  c.run(20);
  TEST_ASSERT_EQUAL_INT32(-320, c.hal.stepper[1].lastMoveSteps);
}

void test_flash_write_failure_is_reported() {
  Rig* r = fresh();
  r->store.failSave = true;
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.force\",\"value\":true}");
  r->send("{\"cmd\":\"cfg.save\",\"id\":2}");
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"err\",\"id\":2,\"code\":\"store\"}"));
  r->send("{\"cmd\":\"cfg.get\",\"id\":3}");
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"cfg\",\"id\":3,\"saved\":false}"));
  delete r;
}

void test_cfg_reset_releases_everything_and_erases_the_store() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"invert.enable\",\"value\":true}");
  r->send("{\"cmd\":\"cfg.save\",\"id\":2}");
  r->send("{\"cmd\":\"bench.enable\",\"id\":3,\"on\":true}");
  r->send("{\"cmd\":\"bench.servo.attach\",\"id\":4}");
  TEST_ASSERT_TRUE(r->hal.enPinHigh);  // energised on the inverted board
  r->send("{\"cmd\":\"cfg.reset\",\"id\":5}");
  TEST_ASSERT_TRUE(r->cfg == Config());
  TEST_ASSERT_FALSE(r->store.has);
  TEST_ASSERT_FALSE(r->hal.driversEnabled());
  TEST_ASSERT_TRUE(r->hal.enPinHigh);  // "off" for the default polarity
  TEST_ASSERT_FALSE(r->hal.servoAttachedRaw);
  delete r;
}

void test_every_flip_reaches_the_hardware_layer() {
  Rig* r = fresh();
  const char* keys[] = {"invert.advDir", "invert.rotDir", "invert.force", "invert.depth", "invert.rotHome"};
  for (const char* k : keys) {
    r->send(std::string("{\"cmd\":\"cfg.set\",\"id\":1,\"key\":\"") + k + "\",\"value\":true}");
  }
  ADV(r, "toward", 1);
  r->run(700);
  ROT(r, "plus", 9);
  r->run(900);
  TEST_ASSERT_EQUAL_INT32(-400, r->hal.stepper[0].lastMoveSteps);
  TEST_ASSERT_EQUAL_INT32(-320, r->hal.stepper[1].lastMoveSteps);
  r->hal.hxValue = 84500;
  r->hal.asRaw = 1200;
  r->run(100);
  JsonDocument io = r->read();
  TEST_ASSERT_EQUAL_INT(-84500, io["force"]["val"].as<int>());
  TEST_ASSERT_TRUE(io["depth"]["deg"].as<double>() < -17.0);
  TEST_ASSERT_TRUE(io["rotHome"]["on"].as<bool>());  // raw low, inverted
  TEST_ASSERT_TRUE(fabs(io["adv"]["mm"].as<double>() - 1.0) < 0.01);
  TEST_ASSERT_TRUE(fabs(io["rot"]["deg"].as<double>() - 9.0) < 0.03);
  delete r;
}

// ====================================================== debug + pulse
void test_pulse_toggles_at_1_hz_and_times_out() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.debug\",\"id\":1,\"on\":true}");
  r->send("{\"cmd\":\"bench.pulse\",\"id\":2,\"gpio\":15,\"on\":true}");
  int highs = 0;
  bool last = false;
  for (int i = 0; i < 10000; i++) {
    if (i % 500 == 0) r->proto.handleLine("{\"cmd\":\"ping\",\"id\":3}", r->hal.nowMs());
    r->hal.advance(1);
    r->bench.tick();
    const bool level = r->hal.levels[15];
    if (level && !last) highs++;
    last = level;
  }
  TEST_ASSERT_EQUAL_INT(10, highs);  // 10 s at 1 Hz
  r->runAlive(51000);
  TEST_ASSERT_EQUAL_INT(-1, r->hal.pulsePin());
  TEST_ASSERT_FALSE(r->hal.levels[15]);
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":2,\"reason\":\"timeout\",\"what\":\"pulse\",\"gpio\":15}"));
  delete r;
}

void test_pulse_never_touches_a_pin_outside_the_allowed_six() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.debug\",\"id\":1,\"on\":true}");
  for (int gpio = -2; gpio < 70; gpio++) {
    r->send("{\"cmd\":\"bench.pulse\",\"id\":2,\"gpio\":" + std::to_string(gpio) + ",\"on\":true}");
    r->runAlive(600);
    r->send("{\"cmd\":\"bench.pulse\",\"id\":3,\"on\":false}");
  }
  for (const auto& w : r->hal.pulseWrites) {
    const uint8_t g = w.first;
    TEST_ASSERT_TRUE(g == 4 || g == 5 || g == 6 || g == 7 || g == 15 || g == 13);
  }
  TEST_ASSERT_EQUAL_INT(6, r->hal.pulseBegins);
  TEST_ASSERT_EQUAL_INT(6, r->hal.pulseEnds);
  TEST_ASSERT_TRUE(r->hal.enPinHigh);  // EN ended at "off"
  delete r;
}

void test_pulsing_the_hx711_clock_does_not_raise_a_sensor_error() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.debug\",\"id\":1,\"on\":true}");
  r->send("{\"cmd\":\"bench.pulse\",\"id\":2,\"gpio\":13,\"on\":true}");
  const int reads = r->hal.hxReads;
  r->runAlive(3000);
  TEST_ASSERT_EQUAL_INT(reads, r->hal.hxReads);  // the chip is left alone
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"error\"}"));
  r->send("{\"cmd\":\"bench.pulse\",\"id\":3,\"on\":false}");
  r->runAlive(100);
  JsonDocument io = r->read();
  TEST_ASSERT_TRUE(io["force"]["ok"].as<bool>());
  delete r;
}

void test_turning_debug_off_ends_a_pulse() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.debug\",\"id\":1,\"on\":true}");
  r->send("{\"cmd\":\"bench.pulse\",\"id\":2,\"gpio\":7,\"on\":true}");
  r->send("{\"cmd\":\"bench.debug\",\"id\":3,\"on\":false}");
  TEST_ASSERT_EQUAL_INT(-1, r->hal.pulsePin());
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":2,\"what\":\"pulse\",\"gpio\":7}"));
  delete r;
}

// ============================================================ stream
void test_watch_rate_and_it_never_delays_replies() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.watch\",\"id\":1,\"on\":true,\"hz\":20}");
  r->runAlive(2000);
  TEST_ASSERT_INT_WITHIN(2, 40, r->count("{\"ev\":\"io\"}"));
  r->clear();
  r->sink.room = 0;  // the USB buffer is full
  r->runAlive(1000);
  TEST_ASSERT_EQUAL_INT(0, r->count("{\"ev\":\"io\"}"));  // frames dropped, not queued
  TEST_ASSERT_TRUE(r->proto.dropped() > 10);
  TEST_ASSERT_TRUE(r->count("{\"ev\":\"ack\",\"id\":999999}") >= 2);  // pings still acked
  delete r;
}

void test_identify_blinks_five_times() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.identify\",\"id\":1}");
  TEST_ASSERT_TRUE(r->hal.led);
  r->runAlive(3100);
  TEST_ASSERT_FALSE(r->hal.led);
  TEST_ASSERT_EQUAL_INT(10, r->hal.ledWrites);  // 5 x on, 5 x off
  TEST_ASSERT_TRUE(r->has("{\"ev\":\"done\",\"id\":1,\"what\":\"identify\"}"));
  delete r;
}

void test_every_output_line_is_valid_json_under_a_mixed_workload() {
  Rig* r = fresh();
  r->send("{\"cmd\":\"bench.watch\",\"id\":1,\"on\":true,\"hz\":20}");
  r->send("{\"cmd\":\"bench.debug\",\"id\":2,\"on\":true}");
  r->send("{\"cmd\":\"bench.pins\",\"id\":3}");
  r->send("{\"cmd\":\"cfg.get\",\"id\":4}");
  r->send("{\"cmd\":\"hello\"}");
  ADV(r, "toward", 1);
  r->runAlive(1200);
  r->sendBytes("{bad\n\n\r\n{\"cmd\":\"nope\",\"id\":1}\n");
  TEST_ASSERT_TRUE(r->sink.lines.size() > 20);
  size_t longest = 0;
  for (const std::string& l : r->sink.lines) {
    JsonDocument d;
    TEST_ASSERT_TRUE_MESSAGE(deserializeJson(d, l) == DeserializationError::Ok, l.c_str());
    TEST_ASSERT_TRUE(d["ev"].is<const char*>());
    if (l.size() > longest) longest = l.size();
  }
  TEST_ASSERT_TRUE(longest < 1024);  // fits the 4 kB port buffers many times over
  TEST_ASSERT_EQUAL_UINT32(0, r->proto.dropped());
  delete r;
}

void test_the_command_table_is_exactly_the_documented_one() {
  Rig r;
  const char* want[] = {
      "hello", "ping", "stop", "cfg.get", "cfg.set", "cfg.save", "cfg.reset",
      "bench.read", "bench.watch", "bench.identify", "bench.i2c.scan",
      "bench.enable", "bench.adv", "bench.rot", "bench.servo.attach",
      "bench.servo", "bench.servo.mark", "bench.servo.clear",
      "bench.servo.release", "bench.tare", "bench.zero", "bench.debug",
      "bench.pins", "bench.pulse"};
  auto names = r.proto.commandNames();
  TEST_ASSERT_EQUAL_UINT(sizeof(want) / sizeof(want[0]), names.size());
  for (size_t i = 0; i < names.size(); i++) {
    TEST_ASSERT_EQUAL_STRING(want[i], names[i].c_str());
  }
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_boot_is_safe_drivers_off_servo_untouched_nothing_moving);
  RUN_TEST(test_boot_respects_stored_invert_enable);
  RUN_TEST(test_boot_with_corrupt_stored_config_uses_defaults);
  RUN_TEST(test_boot_reports_the_reset_reason);
  RUN_TEST(test_advance_is_bounded_per_command);
  RUN_TEST(test_advance_speed_is_capped_and_has_acceleration);
  RUN_TEST(test_rotation_is_bounded_per_command_and_capped_in_speed);
  RUN_TEST(test_move_waits_for_the_enable_settle_time);
  RUN_TEST(test_move_reports_done_with_the_distance);
  RUN_TEST(test_only_one_motion_at_a_time_never_queued);
  RUN_TEST(test_stepper_driver_fault_is_reported_and_clears_the_move);
  RUN_TEST(test_rotation_wind_guard);
  RUN_TEST(test_stop_is_immediate_and_de_energises_everything);
  RUN_TEST(test_stop_during_the_enable_settle_time_cancels_the_move);
  RUN_TEST(test_stop_runs_without_an_id_with_a_bad_id_and_with_extra_fields);
  RUN_TEST(test_stop_respects_invert_enable);
  RUN_TEST(test_motion_stops_when_the_host_goes_silent);
  RUN_TEST(test_any_valid_line_keeps_the_link_alive);
  RUN_TEST(test_garbage_does_not_keep_the_link_alive);
  RUN_TEST(test_heartbeat_also_releases_a_holding_servo_and_idle_drivers);
  RUN_TEST(test_heartbeat_stops_the_stream_and_a_pulse);
  RUN_TEST(test_motion_works_again_after_a_heartbeat_stop);
  RUN_TEST(test_never_toward_home_while_home_reads_pressed);
  RUN_TEST(test_a_broken_home_wire_reads_pressed_and_blocks_the_same_way);
  RUN_TEST(test_move_away_stops_within_one_loop_pass_of_the_switch_tripping);
  RUN_TEST(test_move_toward_phantom_also_stops_on_a_new_press);
  RUN_TEST(test_leaving_the_switch_toward_the_phantom_is_allowed);
  RUN_TEST(test_home_pressed_during_the_settle_time_cancels_a_move_away);
  RUN_TEST(test_home_guard_follows_invert_adv_home);
  RUN_TEST(test_home_guard_is_about_the_machine_not_the_motor_sign);
  RUN_TEST(test_rotation_is_not_blocked_by_the_home_inputs);
  RUN_TEST(test_drivers_release_after_30_s_idle);
  RUN_TEST(test_idle_timer_starts_when_the_last_move_ends);
  RUN_TEST(test_idle_release_also_lets_go_of_the_servo);
  RUN_TEST(test_servo_needs_an_explicit_attach);
  RUN_TEST(test_servo_step_is_bounded_to_5_degrees);
  RUN_TEST(test_servo_is_slew_limited);
  RUN_TEST(test_servo_never_leaves_limits_or_envelope_under_a_long_random_walk);
  RUN_TEST(test_servo_attach_clamps_the_start_into_the_limits);
  RUN_TEST(test_servo_mark_and_inversion);
  RUN_TEST(test_stop_freezes_the_servo_and_stops_the_pulses);
  RUN_TEST(test_missing_hx711_is_reported_once_and_never_blocks);
  RUN_TEST(test_hx711_dying_mid_tare_times_out);
  RUN_TEST(test_force_noise_and_sample_rate);
  RUN_TEST(test_missing_as5600_is_reported_once_and_polled_slowly);
  RUN_TEST(test_stuck_i2c_bus_is_reported_and_scan_gives_up_early);
  RUN_TEST(test_i2c_scan_is_spread_over_loop_passes_and_pauses_depth_polling);
  RUN_TEST(test_home_counter_debounces);
  RUN_TEST(test_config_persists_only_after_save);
  RUN_TEST(test_flash_write_failure_is_reported);
  RUN_TEST(test_cfg_reset_releases_everything_and_erases_the_store);
  RUN_TEST(test_every_flip_reaches_the_hardware_layer);
  RUN_TEST(test_pulse_toggles_at_1_hz_and_times_out);
  RUN_TEST(test_pulse_never_touches_a_pin_outside_the_allowed_six);
  RUN_TEST(test_pulsing_the_hx711_clock_does_not_raise_a_sensor_error);
  RUN_TEST(test_turning_debug_off_ends_a_pulse);
  RUN_TEST(test_watch_rate_and_it_never_delays_replies);
  RUN_TEST(test_identify_blinks_five_times);
  RUN_TEST(test_every_output_line_is_valid_json_under_a_mixed_workload);
  RUN_TEST(test_the_command_table_is_exactly_the_documented_one);
  return UNITY_END();
}
