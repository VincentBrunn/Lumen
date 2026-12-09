// The bench protocol, TypeScript side. Single written source: docs/bench/protocol.md.
// Machine-checked examples: firmware/test/fixtures/protocol-fixtures.json (the tests in ui/tester/test load it).
// Every constant here mirrors firmware/lib/pm_config/src/pm_config.h. If the firmware changes, change both.

export const FW_VERSION = "0.1.0";
export const PROTO_VERSION = 1;
export const CONFIG_VERSION = 1;
export const BAUD = 115200;
/** Longest command line the firmware accepts (bytes, without the newline). */
export const MAX_LINE_BYTES = 512;

/** The firmware's command table, in registration order (pm_bench.cpp `registerCommands`). */
export const COMMANDS = [
  "hello",
  "ping",
  "stop",
  "cfg.get",
  "cfg.set",
  "cfg.save",
  "cfg.reset",
  "bench.read",
  "bench.watch",
  "bench.identify",
  "bench.i2c.scan",
  "bench.enable",
  "bench.adv",
  "bench.rot",
  "bench.servo.attach",
  "bench.servo",
  "bench.servo.mark",
  "bench.servo.clear",
  "bench.servo.release",
  "bench.tare",
  "bench.zero",
  "bench.debug",
  "bench.pins",
  "bench.pulse",
] as const;
export type CommandName = (typeof COMMANDS)[number];
/** Commands that also run without an id (and then answer with `"id": null`). */
export const ID_OPTIONAL: readonly CommandName[] = ["hello", "stop"];

export const ERROR_CODES = [
  "bad_json",
  "too_long",
  "bad_cmd",
  "unknown_cmd",
  "bad_id",
  "bad_arg",
  "out_of_range",
  "unknown_key",
  "busy",
  "home_pressed",
  "wind_limit",
  "servo_limit",
  "not_attached",
  "not_ready",
  "debug_off",
  "bad_pin",
  "store",
  "fault",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

// ------------------------------------------------------------------ pins
export const PINS = {
  ADV_STEP: 4,
  ADV_DIR: 5,
  DRV_EN: 6,
  ROT_STEP: 7,
  ROT_DIR: 15,
  SERVO_PWM: 16,
  ROT_HOME: 18,
  I2C_SDA: 8,
  I2C_SCL: 9,
  HX_DOUT: 12,
  HX_SCK: 13,
  ADV_HOME: 14,
  LED_A: 48,
  LED_B: 38,
  AS5600_ADDR: 0x36,
} as const;

export type PinDir = "out" | "in" | "bidir";
export interface PinInfo {
  gpio: number;
  net: string;
  dir: PinDir;
  /** May be toggled at 1 Hz in debug mode. */
  pulse: boolean;
}

/** The 12 assigned GPIOs in wiring-table order. Debug mode shows these and nothing else. */
export const ASSIGNED_PINS: readonly PinInfo[] = [
  { gpio: 4, net: "ADV_STEP", dir: "out", pulse: true },
  { gpio: 5, net: "ADV_DIR", dir: "out", pulse: true },
  { gpio: 6, net: "DRV_EN", dir: "out", pulse: true },
  { gpio: 7, net: "ROT_STEP", dir: "out", pulse: true },
  { gpio: 15, net: "ROT_DIR", dir: "out", pulse: true },
  { gpio: 16, net: "SERVO_PWM", dir: "out", pulse: false },
  { gpio: 18, net: "ROT_HOME", dir: "in", pulse: false },
  { gpio: 8, net: "I2C_SDA", dir: "bidir", pulse: false },
  { gpio: 9, net: "I2C_SCL", dir: "bidir", pulse: false },
  { gpio: 12, net: "HX_DOUT", dir: "in", pulse: false },
  { gpio: 13, net: "HX_SCK", dir: "out", pulse: true },
  { gpio: 14, net: "ADV_HOME", dir: "in", pulse: false },
];

export const findPin = (gpio: number) => ASSIGNED_PINS.find((p) => p.gpio === gpio);

// ------------------------------------------------------------ kinematics
export const KIN = {
  ADV_STEPS_PER_MM: 400,
  ROT_STEPS_PER_DEG: 12800 / 360,
  SERVO_US_PER_DEG: 10,
  AS5600_DEG_PER_COUNT: 360 / 4096,
} as const;

// ----------------------------------------------------------- hard limits
export const LIM = {
  ADV_MAX_MM_PER_CMD: 10,
  ADV_MAX_SPEED_MM_S: 5,
  ADV_DEFAULT_SPEED_MM_S: 2,
  ADV_ACCEL_MM_S2: 20,
  ROT_MAX_DEG_PER_CMD: 45,
  ROT_MAX_SPEED_DEG_S: 30,
  ROT_DEFAULT_SPEED_DEG_S: 15,
  ROT_ACCEL_DEG_S2: 120,
  ROT_WIND_LIMIT_DEG: 370,
  SERVO_MAX_DEG_PER_CMD: 5,
  SERVO_HARD_MIN_US: 600,
  SERVO_HARD_MAX_US: 2400,
  SERVO_MIN_SPAN_US: 50,
  SERVO_SLEW_US_PER_S: 300,
  SERVO_DEFAULT_START_US: 1500,
  HEARTBEAT_MS: 2000,
  IDLE_RELEASE_MS: 30000,
  ENABLE_SETTLE_MS: 5,
  WATCH_MIN_HZ: 1,
  WATCH_MAX_HZ: 20,
  WATCH_DEFAULT_HZ: 10,
  HX_TIMEOUT_MS: 500,
  DEPTH_POLL_MS: 20,
  DEPTH_RETRY_MS: 500,
  TARE_SAMPLES: 16,
  TARE_TIMEOUT_MS: 1500,
  PULSE_HALF_PERIOD_MS: 500,
  PULSE_MAX_MS: 60000,
  HOME_DEBOUNCE_MS: 5,
} as const;

// ---------------------------------------------------------- device config
export interface InvertFlags {
  enable: boolean;
  advDir: boolean;
  rotDir: boolean;
  servo: boolean;
  advHome: boolean;
  rotHome: boolean;
  force: boolean;
  depth: boolean;
}
export type InvertKey = keyof InvertFlags;

export interface ServoConfig {
  minUs: number;
  maxUs: number;
  startUs: number;
  inSet: boolean;
  outSet: boolean;
}

/** The device config exactly as `{"ev":"cfg"}` carries it. */
export interface DeviceConfig {
  v: number;
  invert: InvertFlags;
  servo: ServoConfig;
}

export const defaultConfig = (): DeviceConfig => ({
  v: CONFIG_VERSION,
  invert: { enable: false, advDir: false, rotDir: false, servo: false, advHome: false, rotHome: false, force: false, depth: false },
  servo: { minUs: LIM.SERVO_HARD_MIN_US, maxUs: LIM.SERVO_HARD_MAX_US, startUs: LIM.SERVO_DEFAULT_START_US, inSet: false, outSet: false },
});

export const cloneConfig = (c: DeviceConfig): DeviceConfig => ({ v: c.v, invert: { ...c.invert }, servo: { ...c.servo } });

export const configEquals = (a: DeviceConfig, b: DeviceConfig) =>
  (Object.keys(a.invert) as InvertKey[]).every((k) => a.invert[k] === b.invert[k]) &&
  (Object.keys(a.servo) as (keyof ServoConfig)[]).every((k) => a.servo[k] === b.servo[k]);

export const CONFIG_KEYS = [
  "invert.enable",
  "invert.advDir",
  "invert.rotDir",
  "invert.servo",
  "invert.advHome",
  "invert.rotHome",
  "invert.force",
  "invert.depth",
  "servo.minUs",
  "servo.maxUs",
  "servo.startUs",
  "servo.inSet",
  "servo.outSet",
] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];

// ---------------------------------------------------------------- words
/** Direction words on the wire. Fixed to the machine, never to a viewpoint. */
export type AdvDir = "toward" | "away";
export type RotDir = "plus" | "minus";
export type ServoDir = "out" | "in";

// --------------------------------------------------------------- events
export interface IoEvent {
  ev: "io";
  id?: number | null;
  t: number;
  en: boolean;
  adv: { mm: number; mv: boolean };
  rot: { deg: number; mv: boolean };
  servo: { on: boolean; us: number; mv: boolean; at: "" | "out" | "in" };
  advHome: { raw: 0 | 1; on: boolean; n: number };
  rotHome: { raw: 0 | 1; on: boolean; n: number };
  force: { ok: boolean; raw: number; val: number; noise: number; sps: number; rail: boolean };
  depth: { ok: boolean; mag: "ok" | "weak" | "strong" | "none"; raw: number; deg: number; agc: number };
  pulse?: number;
  pins?: Record<string, 0 | 1>;
}

export interface HelloEvent {
  ev: "hello";
  id: number | null;
  fw: string;
  proto: number;
  mode: string;
  board: string;
  reset: string;
  uptime: number;
}

export interface CfgEvent {
  ev: "cfg";
  id?: number | null;
  saved: boolean;
  cfg: DeviceConfig;
}

export interface PinsEvent {
  ev: "pins";
  id: number | null;
  pins: (PinInfo & { level: 0 | 1 })[];
}

export interface AckEvent {
  ev: "ack";
  id: number | null;
  ok: true;
  [k: string]: unknown;
}

export interface ErrEvent {
  ev: "err";
  id: number | null;
  code: ErrorCode;
  msg: string;
}

/** Any line the device sends. Narrow on `ev`. */
export type DeviceEvent = { ev: string; id?: number | null; [k: string]: unknown };

/** Events that end a started action (a move, a tare, a scan, identify, a pulse). */
export const COMPLETION_EVENTS = ["done", "stopped", "error", "tare", "i2c"] as const;

/** Parse one received line. Anything that is not one JSON object with a string `ev` is ignored (boot loader text). */
export function parseDeviceLine(line: string): DeviceEvent | null {
  const text = line.trim();
  if (!text.startsWith("{")) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    if (typeof (v as { ev?: unknown }).ev !== "string") return null;
    return v as DeviceEvent;
  } catch {
    return null;
  }
}
