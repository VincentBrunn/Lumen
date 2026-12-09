// SimFirmware: a line-for-line TypeScript model of the bench firmware, used by SimBoard.
//
// Ported from firmware/lib/{pm_config,pm_hal,pm_proto,pm_bench}. Same layers, same order of checks, same
// numbers, so the shared fixtures (firmware/test/fixtures/protocol-fixtures.json) pass on both sides:
//   Proto  - JSON-lines framing, id rules, ack/err            (pm_proto.cpp)
//   Hal    - the only place polarity (invert.*) is applied      (pm_hal.cpp)
//   Bench  - commands, limits and the safety rules              (pm_bench.cpp)
// Below the Hal sits a RawHal (SimHardware), the pretend board with its physics and injectable faults.
//
// When pm_bench.cpp changes, change this file the same way; the fixture tests catch a mismatch.
import {
  ASSIGNED_PINS,
  CONFIG_VERSION,
  FW_VERSION,
  KIN,
  LIM,
  MAX_LINE_BYTES,
  PINS,
  PROTO_VERSION,
  cloneConfig,
  configEquals,
  defaultConfig,
  findPin,
  type CommandName,
  type DeviceConfig,
  type ErrorCode,
} from "../board/protocol";

// ---------------------------------------------------------------- numbers
/** C `round`/`lround`: halves go away from zero (JS Math.round sends -0.5 to 0). */
export const cround = (x: number) => (x < 0 ? -Math.round(-x) : Math.round(x));
const r3 = (v: number) => cround(v * 1000) / 1000;

export const advMmToSteps = (mm: number) => cround(mm * KIN.ADV_STEPS_PER_MM);
export const advStepsToMm = (steps: number) => steps / KIN.ADV_STEPS_PER_MM;
export const rotDegToSteps = (deg: number) => cround(deg * KIN.ROT_STEPS_PER_DEG);
export const rotStepsToDeg = (steps: number) => steps / KIN.ROT_STEPS_PER_DEG;

/** Shortest signed step between two 12-bit encoder readings (-2048..2047). */
export function unwrap12(prev: number, cur: number) {
  let d = (cur & 0x0fff) - (prev & 0x0fff);
  if (d > 2047) d -= 4096;
  if (d < -2048) d += 4096;
  return d;
}

// ------------------------------------------------------------------ config
export type CfgErr = "ok" | "unknown_key" | "bad_type" | "out_of_range";

const BOOL_KEYS: Record<string, [keyof DeviceConfig, string]> = {
  "invert.enable": ["invert", "enable"],
  "invert.advDir": ["invert", "advDir"],
  "invert.rotDir": ["invert", "rotDir"],
  "invert.servo": ["invert", "servo"],
  "invert.advHome": ["invert", "advHome"],
  "invert.rotHome": ["invert", "rotHome"],
  "invert.force": ["invert", "force"],
  "invert.depth": ["invert", "depth"],
  "servo.inSet": ["servo", "inSet"],
  "servo.outSet": ["servo", "outSet"],
};

const isWholeNumber = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && Math.abs(v) < 1e9;

/** pm_config.cpp `configSet`: set one value by dotted key, in place. */
export function configSet(cfg: DeviceConfig, key: unknown, value: unknown): CfgErr {
  if (typeof key !== "string") return "unknown_key";
  const b = BOOL_KEYS[key];
  if (b) {
    if (typeof value !== "boolean") return "bad_type";
    (cfg[b[0]] as unknown as Record<string, boolean>)[b[1]] = value;
    return "ok";
  }
  const isMin = key === "servo.minUs";
  const isMax = key === "servo.maxUs";
  const isStart = key === "servo.startUs";
  if (!isMin && !isMax && !isStart) return "unknown_key";
  if (typeof value === "boolean") return "bad_type";
  if (!isWholeNumber(value)) return "bad_type";
  const us = value;
  if (us < LIM.SERVO_HARD_MIN_US || us > LIM.SERVO_HARD_MAX_US) return "out_of_range";
  if (isMin) {
    if (us + LIM.SERVO_MIN_SPAN_US > cfg.servo.maxUs) return "out_of_range";
    cfg.servo.minUs = us;
  } else if (isMax) {
    if (cfg.servo.minUs + LIM.SERVO_MIN_SPAN_US > us) return "out_of_range";
    cfg.servo.maxUs = us;
  } else {
    cfg.servo.startUs = us;
  }
  return "ok";
}

/** pm_config.cpp `configFromJson`: tolerant load; bad values keep their default. Null if `input` is not an object. */
export function configFromJson(input: unknown): DeviceConfig | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const order = [
    "invert.enable",
    "invert.advDir",
    "invert.rotDir",
    "invert.servo",
    "invert.advHome",
    "invert.rotHome",
    "invert.force",
    "invert.depth",
    "servo.maxUs",
    "servo.minUs",
    "servo.startUs",
    "servo.inSet",
    "servo.outSet",
  ];
  const fresh = defaultConfig();
  for (const key of order) {
    const [group, field] = key.split(".");
    const g = (input as Record<string, unknown>)[group];
    if (!g || typeof g !== "object") continue;
    const v = (g as Record<string, unknown>)[field];
    if (v === undefined || v === null) continue;
    configSet(fresh, key, v);
  }
  return fresh;
}

export const configSerialize = (cfg: DeviceConfig) =>
  JSON.stringify({ v: CONFIG_VERSION, invert: { ...cfg.invert }, servo: { ...cfg.servo } });

export function configDeserialize(text: string | null): DeviceConfig {
  if (!text) return defaultConfig();
  try {
    return configFromJson(JSON.parse(text)) ?? defaultConfig();
  } catch {
    return defaultConfig();
  }
}

/** Where the device config is kept between power cycles (NVS on the ESP32). */
export interface ConfigStore {
  load(): string | null;
  save(text: string): boolean;
  clear(): boolean;
}

export class MemoryStore implements ConfigStore {
  text: string | null = null;
  failSave = false;
  load() {
    return this.text;
  }
  save(t: string) {
    if (this.failSave) return false;
    this.text = t;
    return true;
  }
  clear() {
    this.text = null;
    return true;
  }
}

// ------------------------------------------------------------------- servo
const clampHard = (us: number) => Math.min(LIM.SERVO_HARD_MAX_US, Math.max(LIM.SERVO_HARD_MIN_US, us));
const mirror = (us: number) => 3000 - us;
export const servoLogicalToPhys = (cfg: DeviceConfig, l: number) => (cfg.invert.servo ? mirror(clampHard(l)) : clampHard(l));
export const servoPhysToLogical = (cfg: DeviceConfig, p: number) => (cfg.invert.servo ? mirror(clampHard(p)) : clampHard(p));
export const servoLogicalMin = (cfg: DeviceConfig) => (cfg.invert.servo ? mirror(clampHard(cfg.servo.maxUs)) : clampHard(cfg.servo.minUs));
export const servoLogicalMax = (cfg: DeviceConfig) => (cfg.invert.servo ? mirror(clampHard(cfg.servo.minUs)) : clampHard(cfg.servo.maxUs));
export function servoClampLogical(cfg: DeviceConfig, logicalUs: number) {
  let lo = servoLogicalMin(cfg);
  let hi = servoLogicalMax(cfg);
  if (lo > hi) lo = hi = 1500;
  let v = logicalUs;
  if (v < lo) v = lo;
  if (v > hi) v = hi;
  return clampHard(v);
}

// --------------------------------------------------------------- raw board
export const Axis = { Adv: 0, Rot: 1 } as const;
export type Axis = (typeof Axis)[keyof typeof Axis];
export type I2cProbe = "ack" | "nack" | "bus";
export type DepthStatus = "ok" | "missing" | "bus";
export const AS5600_MH = 0x08; // magnet too strong
export const AS5600_ML = 0x10; // magnet too weak
export const AS5600_MD = 0x20; // magnet detected
export interface DepthRaw {
  status: DepthStatus;
  raw: number;
  magnet: number;
  agc: number;
}

/** The raw virtuals of pm_hal.h. SimHardware implements them. */
export interface RawHal {
  nowMs(): number;
  rawEnablePin(high: boolean): void;
  rawAxisMove(a: Axis, steps: number, stepsPerSec: number, accel: number): boolean;
  rawAxisStop(a: Axis): void;
  rawAxisMoving(a: Axis): boolean;
  rawAxisPosition(a: Axis): number;
  rawAxisSetPosition(a: Axis, pos: number): void;
  rawServoAttach(): void;
  rawServoWriteUs(physUs: number): void;
  rawServoDetach(): void;
  rawForceReady(): boolean;
  rawForceRead(): number;
  rawDepthRead(): DepthRaw;
  rawI2cProbe(addr: number): I2cProbe;
  rawLed(on: boolean): void;
  rawPinLevel(gpio: number): boolean;
  rawResetReason(): string;
  rawPulseBegin(gpio: number): boolean;
  rawPulseWrite(gpio: number, high: boolean): void;
  rawPulseEnd(gpio: number): void;
}

// ---------------------------------------------------------------------- Hal
/** pm_hal.cpp: translates machine words into pin levels and step signs using invert.*. */
class Hal {
  private driversOn = false;
  private servoOn = false;
  private servoPhys: number = LIM.SERVO_DEFAULT_START_US;
  private forceRawV = 0;
  private depthAcc = 0;
  private depthHavePrev = false;
  private depthPrev = 0;
  private pulsePinV = -1;

  constructor(
    private raw: RawHal,
    private cfg: () => DeviceConfig,
  ) {}

  nowMs() {
    return this.raw.nowMs();
  }
  private enablePinLevel(on: boolean) {
    return on === this.cfg().invert.enable;
  }

  driversEnable(on: boolean) {
    if (this.pulsePinV === PINS.DRV_EN) on = false;
    if (!on) {
      this.raw.rawAxisStop(Axis.Adv);
      this.raw.rawAxisStop(Axis.Rot);
    }
    this.driversOn = on;
    if (this.pulsePinV !== PINS.DRV_EN) this.raw.rawEnablePin(this.enablePinLevel(on));
  }
  driversEnabled() {
    return this.driversOn;
  }

  static axisMaxStepsPerSec(a: Axis) {
    const v = a === Axis.Adv ? LIM.ADV_MAX_SPEED_MM_S * KIN.ADV_STEPS_PER_MM : LIM.ROT_MAX_SPEED_DEG_S * KIN.ROT_STEPS_PER_DEG;
    return Math.ceil(v);
  }
  private inv(a: Axis) {
    return a === Axis.Adv ? this.cfg().invert.advDir : this.cfg().invert.rotDir;
  }
  axisMove(a: Axis, logicalSteps: number, sps: number, accel: number) {
    if (!this.driversOn) return false;
    if (this.pulsePinV >= 0) return false;
    if (logicalSteps === 0) return true;
    if (sps === 0 || sps > Hal.axisMaxStepsPerSec(a)) return false;
    if (accel === 0) return false;
    return this.raw.rawAxisMove(a, this.inv(a) ? -logicalSteps : logicalSteps, sps, accel);
  }
  axisStop(a: Axis) {
    this.raw.rawAxisStop(a);
  }
  axisMoving(a: Axis) {
    return this.raw.rawAxisMoving(a);
  }
  axisPosition(a: Axis) {
    const p = this.raw.rawAxisPosition(a);
    return this.inv(a) ? -p : p;
  }
  axisZero(a: Axis) {
    this.raw.rawAxisSetPosition(a, 0);
  }

  advHomeRaw() {
    return this.raw.rawPinLevel(PINS.ADV_HOME);
  }
  rotHomeRaw() {
    return this.raw.rawPinLevel(PINS.ROT_HOME);
  }
  advHomePressed() {
    return this.advHomeRaw() !== this.cfg().invert.advHome;
  }
  rotHomeActive() {
    return this.rotHomeRaw() !== this.cfg().invert.rotHome;
  }

  servoWrite(logicalUs: number) {
    const cfg = this.cfg();
    const l = servoClampLogical(cfg, logicalUs);
    const p = clampHard(servoLogicalToPhys(cfg, l));
    if (!this.servoOn) {
      this.raw.rawServoAttach();
      this.servoOn = true;
    }
    this.servoPhys = p;
    this.raw.rawServoWriteUs(p);
    return l;
  }
  servoRelease() {
    if (this.servoOn) this.raw.rawServoDetach();
    this.servoOn = false;
  }
  servoAttached() {
    return this.servoOn;
  }
  servoPhysUs() {
    return this.servoPhys;
  }

  forceReady() {
    return this.raw.rawForceReady();
  }
  forceRead() {
    this.forceRawV = this.raw.rawForceRead();
  }
  forceRaw() {
    return this.forceRawV;
  }
  forceSign() {
    return this.cfg().invert.force ? -1 : 1;
  }

  depthPoll(): DepthRaw {
    const r = this.raw.rawDepthRead();
    if (r.status !== "ok") {
      this.depthHavePrev = false;
      return r;
    }
    r.raw &= 0x0fff;
    if (this.depthHavePrev) this.depthAcc += unwrap12(this.depthPrev, r.raw);
    this.depthPrev = r.raw;
    this.depthHavePrev = true;
    return r;
  }
  depthCounts() {
    return this.cfg().invert.depth ? -this.depthAcc : this.depthAcc;
  }
  depthZero() {
    this.depthAcc = 0;
  }

  i2cProbe(addr: number) {
    return this.raw.rawI2cProbe(addr);
  }
  ledSet(on: boolean) {
    this.raw.rawLed(on);
  }
  pinLevel(gpio: number) {
    return this.raw.rawPinLevel(gpio);
  }
  resetReason() {
    return this.raw.rawResetReason();
  }

  pulseBegin(gpio: number) {
    if (this.pulsePinV >= 0) return false;
    const info = findPin(gpio);
    if (!info || !info.pulse) return false;
    if (this.driversOn) return false;
    if (this.raw.rawAxisMoving(Axis.Adv) || this.raw.rawAxisMoving(Axis.Rot)) return false;
    if (!this.raw.rawPulseBegin(gpio)) return false;
    this.pulsePinV = gpio;
    this.raw.rawPulseWrite(gpio, gpio === PINS.DRV_EN ? this.enablePinLevel(false) : false);
    return true;
  }
  pulseWrite(high: boolean) {
    if (this.pulsePinV < 0) return;
    this.raw.rawPulseWrite(this.pulsePinV, high);
  }
  pulseEnd() {
    if (this.pulsePinV < 0) return;
    const gpio = this.pulsePinV;
    if (gpio === PINS.DRV_EN) {
      this.driversOn = false;
      this.raw.rawPulseWrite(gpio, this.enablePinLevel(false));
    } else {
      this.raw.rawPulseWrite(gpio, false);
    }
    this.raw.rawPulseEnd(gpio);
    this.pulsePinV = -1;
    if (gpio === PINS.DRV_EN) this.raw.rawEnablePin(this.enablePinLevel(false));
  }
  pulsePin() {
    return this.pulsePinV;
  }
}

// ------------------------------------------------------------------- Proto
type Json = Record<string, unknown>;
interface Cmd {
  name: string;
  hasId: boolean;
  id: number;
  args: Json;
}

/** pm_proto.cpp LineBuffer: bytes to lines; a line over 512 bytes is dropped whole and reported once. */
export class LineBuffer {
  private buf: number[] = [];
  private overflow = false;
  private dec = new TextDecoder();
  /** Feed one byte. Returns the line text, "overflow", or null. */
  push(c: number): string | "overflow" | null {
    if (c === 0x0d) return null;
    if (c === 0x0a) {
      if (this.overflow) {
        this.overflow = false;
        this.buf = [];
        return "overflow";
      }
      if (this.buf.length === 0) return null;
      const line = this.dec.decode(new Uint8Array(this.buf));
      this.buf = [];
      return line;
    }
    if (this.overflow) return null;
    if (this.buf.length >= MAX_LINE_BYTES) {
      this.overflow = true;
      this.buf = [];
      return null;
    }
    this.buf.push(c);
    return null;
  }
}

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const isNull = (v: unknown) => v === undefined || v === null;

class Proto {
  private table: { name: string; handler: (c: Cmd) => void; idOptional: boolean }[] = [];
  everHeard = false;
  lastHeardMs = 0;

  constructor(private sink: (line: string) => void) {}

  on(name: CommandName, handler: (c: Cmd) => void, idOptional = false) {
    this.table.push({ name, handler, idOptional });
  }
  commandNames() {
    return this.table.map((e) => e.name);
  }
  emit(doc: Json) {
    this.sink(JSON.stringify(doc));
  }
  static setId(doc: Json, c: Cmd) {
    doc.id = c.hasId ? c.id : null;
  }
  ack(c: Cmd, extra?: Json) {
    const doc: Json = { ev: "ack" };
    Proto.setId(doc, c);
    doc.ok = true;
    if (extra) Object.assign(doc, extra);
    this.emit(doc);
  }
  err(c: Cmd, code: ErrorCode, msg: string) {
    const doc: Json = { ev: "err" };
    Proto.setId(doc, c);
    doc.code = code;
    doc.msg = msg;
    this.emit(doc);
  }
  private errNoCmd(code: ErrorCode, msg: string) {
    this.err({ name: "", hasId: false, id: 0, args: {} }, code, msg);
  }
  handleOverflow() {
    this.errNoCmd("too_long", "line longer than 512 bytes was dropped");
  }
  handleLine(line: string, nowMs: number) {
    // Note: JSON.parse is stricter than ArduinoJson about text after the object ("{...}xyz" is bad_json here and
    // accepted on the board). The page only ever sends JSON.stringify output, so the two never meet.
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch {
      this.errNoCmd("bad_json", "expected one JSON object per line");
      return;
    }
    if (!isObject(obj)) {
      this.errNoCmd("bad_json", "expected one JSON object per line");
      return;
    }
    this.everHeard = true;
    this.lastHeardMs = nowMs;

    const c: Cmd = { name: "", hasId: false, id: 0, args: obj };
    const idv = obj.id;
    let idBad = false;
    if (!isNull(idv)) {
      if (typeof idv === "number" && Number.isInteger(idv) && idv >= 0 && idv <= 4294967295) {
        c.id = idv;
        c.hasId = true;
      } else {
        idBad = true;
      }
    }
    if (typeof obj.cmd !== "string") {
      this.err(c, "bad_cmd", 'missing "cmd" (a string)');
      return;
    }
    c.name = obj.cmd;
    const entry = this.table.find((e) => e.name === c.name);
    if (!entry) {
      this.err(c, "unknown_cmd", "unknown command");
      return;
    }
    if (idBad && !entry.idOptional) {
      this.err(c, "bad_id", '"id" must be a whole number, 0 or above');
      return;
    }
    if (!c.hasId && !entry.idOptional) {
      this.err(c, "bad_id", 'this command needs an "id"');
      return;
    }
    entry.handler(c);
  }
}

// ------------------------------------------------------------------- Bench
const getNumber = (o: Json, key: string): number | null => {
  const v = o[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const getBool = (o: Json, key: string): boolean | null => (typeof o[key] === "boolean" ? (o[key] as boolean) : null);
const getString = (o: Json, key: string): string | null => (typeof o[key] === "string" ? (o[key] as string) : null);

interface Move {
  active: boolean;
  started: boolean;
  hasId: boolean;
  id: number;
  startAtMs: number;
  steps: number;
  sps: number;
  accel: number;
  startPos: number;
  homeAtStart: boolean;
}
const newMove = (): Move => ({ active: false, started: false, hasId: false, id: 0, startAtMs: 0, steps: 0, sps: 0, accel: 0, startPos: 0, homeAtStart: false });
const newServo = () => ({ known: false, cur: 0, tgt: 0, slewing: false, hasId: false, id: 0, lastMs: 0, lastWritten: -1 });
const newScan = () => ({ active: false, hasId: false, id: 0, next: 0, found: [] as number[], busErrors: 0 });
interface Home {
  stable: boolean;
  candidate: boolean;
  candidateSinceMs: number;
  count: number;
}

export interface SimFirmwareOptions {
  raw: RawHal;
  store: ConfigStore;
  /** Every line the firmware writes (no newline). */
  sink: (line: string) => void;
}

/** The firmware: Proto + Bench on a Hal over the given RawHal. Call `boot()`, then `tick()` about every millisecond. */
export class SimFirmware {
  cfg: DeviceConfig = defaultConfig();
  private savedCfg: DeviceConfig = defaultConfig();
  private readonly hal: Hal;
  private readonly proto: Proto;
  private readonly store: ConfigStore;
  private readonly lineBuffer = new LineBuffer();
  private readonly enc = new TextEncoder();

  private move: [Move, Move] = [newMove(), newMove()];
  private servo = newServo();
  private force = {
    ok: false,
    errorReported: false,
    lastSampleMs: 0,
    tareRaw: 0,
    win: new Array<number>(16).fill(0),
    winN: 0,
    winI: 0,
    spsCount: 0,
    spsWindowMs: 0,
    sps: 0,
    tareActive: false,
    tareHasId: false,
    tareId: 0,
    tareSum: 0,
    tareN: 0,
    tareDeadlineMs: 0,
  };
  private depth: { polled: boolean; last: DepthRaw; reported: DepthStatus; nextPollMs: number } = {
    polled: false,
    last: { status: "missing", raw: 0, magnet: 0, agc: 0 },
    reported: "ok",
    nextPollMs: 0,
  };
  private advHome: Home = { stable: false, candidate: false, candidateSinceMs: 0, count: 0 };
  private rotHome: Home = { stable: false, candidate: false, candidateSinceMs: 0, count: 0 };
  private scan = newScan();
  private ident = { active: false, hasId: false, id: 0, startMs: 0, led: false };
  private pulse = { active: false, hasId: false, id: 0, level: false, startMs: 0, nextToggleMs: 0 };

  private watchOn = false;
  private watchPeriodMs = 1000 / LIM.WATCH_DEFAULT_HZ;
  private watchNextMs = 0;
  private debugOn = false;
  private heartbeatTripped = false;
  private lastActiveMs = 0;
  private bootMs = 0;

  constructor(opts: SimFirmwareOptions) {
    this.store = opts.store;
    this.hal = new Hal(opts.raw, () => this.cfg);
    this.proto = new Proto(opts.sink);
    this.registerCommands();
  }

  /** The command table, in registration order. */
  commandNames() {
    return this.proto.commandNames();
  }

  /** What main.cpp does at power-up: load the stored config, then `Bench::begin`. */
  boot() {
    this.cfg = configDeserialize(this.store.load());
    this.begin();
  }

  /** One complete line from the host (already split). */
  handleLine(line: string) {
    this.proto.handleLine(line, this.hal.nowMs());
  }

  /** Raw text from the host, through the 512-byte line splitter (as bytes arrive on the wire). */
  feed(text: string) {
    for (const b of this.enc.encode(text)) {
      const r = this.lineBuffer.push(b);
      if (r === "overflow") this.proto.handleOverflow();
      else if (r !== null) this.proto.handleLine(r, this.hal.nowMs());
    }
  }

  /** Debug-only view for tests and the sim panel. */
  get debugState() {
    return { watchOn: this.watchOn, debugOn: this.debugOn, everHeard: this.proto.everHeard, lastHeardMs: this.proto.lastHeardMs };
  }

  private registerCommands() {
    const p = this.proto;
    p.on("hello", (c) => this.cmdHello(c), true);
    p.on("ping", (c) => p.ack(c));
    p.on(
      "stop",
      (c) => {
        this.stopAll("stop");
        p.ack(c);
      },
      true,
    );
    p.on("cfg.get", (c) => this.cmdCfgGet(c));
    p.on("cfg.set", (c) => this.cmdCfgSet(c));
    p.on("cfg.save", (c) => this.cmdCfgSave(c));
    p.on("cfg.reset", (c) => this.cmdCfgReset(c));
    p.on("bench.read", (c) => this.cmdRead(c));
    p.on("bench.watch", (c) => this.cmdWatch(c));
    p.on("bench.identify", (c) => this.cmdIdentify(c));
    p.on("bench.i2c.scan", (c) => this.cmdI2cScan(c));
    p.on("bench.enable", (c) => this.cmdEnable(c));
    p.on("bench.adv", (c) => this.cmdAxis(c, Axis.Adv));
    p.on("bench.rot", (c) => this.cmdAxis(c, Axis.Rot));
    p.on("bench.servo.attach", (c) => this.cmdServoAttach(c));
    p.on("bench.servo", (c) => this.cmdServo(c));
    p.on("bench.servo.mark", (c) => this.cmdServoMark(c));
    p.on("bench.servo.clear", (c) => this.cmdServoClear(c));
    p.on("bench.servo.release", (c) => this.cmdServoRelease(c));
    p.on("bench.tare", (c) => this.cmdTare(c));
    p.on("bench.zero", (c) => this.cmdZero(c));
    p.on("bench.debug", (c) => this.cmdDebug(c));
    p.on("bench.pins", (c) => this.cmdPins(c));
    p.on("bench.pulse", (c) => this.cmdPulse(c));
  }

  // ------------------------------------------------------------ boot
  private begin() {
    const now = this.hal.nowMs();
    this.bootMs = now;
    this.lastActiveMs = now;
    this.savedCfg = cloneConfig(this.cfg);
    this.hal.driversEnable(false);
    this.resetHome();
    this.force.lastSampleMs = now;
    this.force.spsWindowMs = now;
    this.proto.emit({ ev: "boot", fw: FW_VERSION, proto: PROTO_VERSION, mode: "bench", reset: this.hal.resetReason() });
  }

  anyMotion() {
    return this.move[0].active || this.move[1].active || this.servo.slewing;
  }
  energised() {
    return this.hal.driversEnabled() || this.hal.servoAttached() || this.anyMotion() || this.pulse.active;
  }

  // ------------------------------------------------------------ stop
  private emitMoveEnd(ev: string, reason: string | null, a: Axis, m: Move) {
    const doc: Json = { ev };
    doc.id = m.hasId ? m.id : null;
    if (reason) doc.reason = reason;
    doc.what = a === Axis.Adv ? "adv" : "rot";
    const moved = m.started ? this.hal.axisPosition(a) - m.startPos : 0;
    doc.moved = r3(a === Axis.Adv ? advStepsToMm(moved) : rotStepsToDeg(moved));
    m.active = false;
    m.started = false;
    this.proto.emit(doc);
  }

  private endPulse(reason: string) {
    if (!this.pulse.active) return;
    const gpio = this.hal.pulsePin();
    this.hal.pulseEnd();
    this.pulse.active = false;
    const doc: Json = { ev: reason === "off" || reason === "timeout" ? "done" : "stopped" };
    doc.id = this.pulse.hasId ? this.pulse.id : null;
    doc.reason = reason;
    doc.what = "pulse";
    doc.gpio = gpio;
    this.proto.emit(doc);
  }

  stopAll(reason: string) {
    const wasEnergised = this.hal.driversEnabled() || this.hal.servoAttached();
    for (const a of [Axis.Adv, Axis.Rot]) {
      this.hal.axisStop(a);
      if (this.move[a].active) this.emitMoveEnd("stopped", reason, a, this.move[a]);
    }
    this.endPulse(reason);
    this.hal.driversEnable(false);

    if (this.servo.slewing) {
      this.servo.slewing = false;
      this.servo.tgt = this.servo.cur;
      const doc: Json = { ev: "stopped" };
      doc.id = this.servo.hasId ? this.servo.id : null;
      doc.reason = reason;
      doc.what = "servo";
      doc.us = this.hal.servoPhysUs();
      this.proto.emit(doc);
    }
    this.hal.servoRelease();

    if (wasEnergised && reason !== "stop") this.proto.emit({ ev: "released", reason });
  }

  // ------------------------------------------------------------ tick
  tick() {
    const now = this.hal.nowMs();
    this.tickHeartbeat(now);
    this.tickMoves(now);
    this.tickServo(now);
    this.tickPulse(now);
    this.tickForce(now);
    this.tickDepth(now);
    this.tickHome(this.advHome, this.hal.advHomePressed(), now);
    this.tickHome(this.rotHome, this.hal.rotHomeActive(), now);
    this.tickScan();
    this.tickIdentify(now);
    this.tickIdle(now);
    this.tickWatch(now);
  }

  private touch(now: number) {
    this.lastActiveMs = now;
  }

  private tickHeartbeat(now: number) {
    if (!this.proto.everHeard) return;
    const silent = now - this.proto.lastHeardMs;
    if (silent <= LIM.HEARTBEAT_MS) {
      this.heartbeatTripped = false;
      return;
    }
    if (this.heartbeatTripped) return;
    this.heartbeatTripped = true;
    if (this.energised()) this.stopAll("heartbeat");
    this.watchOn = false;
    this.debugOn = false;
  }

  private tickMoves(now: number) {
    for (const a of [Axis.Adv, Axis.Rot]) {
      const m = this.move[a];
      if (!m.active) continue;
      this.touch(now);

      if (a === Axis.Adv && this.hal.advHomePressed()) {
        if (m.steps < 0 || !m.homeAtStart) {
          if (m.started) this.hal.axisStop(a);
          this.emitMoveEnd("stopped", "home", a, m);
          continue;
        }
      }

      if (!m.started) {
        if (now < m.startAtMs) continue;
        m.startPos = this.hal.axisPosition(a);
        if (!this.hal.axisMove(a, m.steps, m.sps, m.accel)) {
          const doc: Json = { ev: "error" };
          doc.id = m.hasId ? m.id : null;
          doc.code = "stepper_fault";
          doc.msg = "the step generator refused the move";
          doc.what = a === Axis.Adv ? "adv" : "rot";
          m.active = false;
          this.proto.emit(doc);
          continue;
        }
        m.started = true;
        m.startAtMs = now;
        continue;
      }
      if (now - m.startAtMs < 20) continue;
      if (!this.hal.axisMoving(a)) this.emitMoveEnd("done", null, a, m);
    }
  }

  private tickServo(now: number) {
    const s = this.servo;
    if (!s.slewing) return;
    this.touch(now);
    const dt = now - s.lastMs;
    if (dt === 0) return;
    s.lastMs = now;
    const step = (LIM.SERVO_SLEW_US_PER_S * dt) / 1000;
    const diff = s.tgt - s.cur;
    if (Math.abs(diff) <= step) s.cur = s.tgt;
    else s.cur += diff > 0 ? step : -step;
    const w = cround(s.cur);
    if (w !== s.lastWritten) {
      this.hal.servoWrite(w);
      s.lastWritten = w;
    }
    if (s.cur === s.tgt) {
      s.slewing = false;
      const doc: Json = { ev: "done" };
      doc.id = s.hasId ? s.id : null;
      doc.what = "servo";
      doc.us = this.hal.servoPhysUs();
      this.proto.emit(doc);
    }
  }

  private tickPulse(now: number) {
    const p = this.pulse;
    if (!p.active) return;
    this.touch(now);
    if (now - p.startMs >= LIM.PULSE_MAX_MS) {
      this.endPulse("timeout");
      return;
    }
    if (now >= p.nextToggleMs) {
      p.level = !p.level;
      this.hal.pulseWrite(p.level);
      p.nextToggleMs += LIM.PULSE_HALF_PERIOD_MS;
    }
  }

  private forceNoise() {
    const f = this.force;
    if (f.winN === 0) return 0;
    let lo = f.win[0];
    let hi = f.win[0];
    for (let i = 1; i < f.winN; i++) {
      lo = Math.min(lo, f.win[i]);
      hi = Math.max(hi, f.win[i]);
    }
    return hi - lo;
  }

  private tickForce(now: number) {
    const f = this.force;
    if (this.pulse.active && this.hal.pulsePin() === PINS.HX_SCK) {
      f.ok = false;
      f.lastSampleMs = now;
      return;
    }
    if (now - f.spsWindowMs >= 1000) {
      f.sps = f.spsCount;
      f.spsCount = 0;
      f.spsWindowMs = now;
    }
    if (this.hal.forceReady()) {
      this.hal.forceRead();
      const raw = this.hal.forceRaw();
      f.lastSampleMs = now;
      f.spsCount++;
      f.win[f.winI] = raw;
      f.winI = (f.winI + 1) % 16;
      if (f.winN < 16) f.winN++;
      if (!f.ok) {
        f.ok = true;
        if (f.errorReported) {
          f.errorReported = false;
          this.proto.emit({ ev: "recovered", part: "force" });
        }
      }
      if (f.tareActive) {
        f.tareSum += raw;
        f.tareN++;
        if (f.tareN >= LIM.TARE_SAMPLES) {
          f.tareRaw = Math.trunc(f.tareSum / f.tareN);
          f.tareActive = false;
          const doc: Json = { ev: "tare" };
          doc.id = f.tareHasId ? f.tareId : null;
          doc.offset = f.tareRaw;
          doc.n = f.tareN;
          this.proto.emit(doc);
        }
      }
    } else if (now - f.lastSampleMs > LIM.HX_TIMEOUT_MS) {
      f.ok = false;
      f.sps = 0;
      f.winN = 0;
      f.winI = 0;
      if (!f.errorReported) {
        f.errorReported = true;
        this.proto.emit({ ev: "error", part: "force", code: "hx711_not_ready", msg: "HX711 gave no sample for 500 ms (DOUT never went low)" });
      }
    }
    if (f.tareActive && now >= f.tareDeadlineMs) {
      f.tareActive = false;
      const doc: Json = { ev: "error" };
      doc.id = f.tareHasId ? f.tareId : null;
      doc.part = "force";
      doc.code = "tare_timeout";
      doc.msg = "tare did not get 16 samples in time";
      this.proto.emit(doc);
    }
  }

  private tickDepth(now: number) {
    const d = this.depth;
    if (this.scan.active) return;
    if (now < d.nextPollMs) return;
    d.last = this.hal.depthPoll();
    d.polled = true;
    const st = d.last.status;
    d.nextPollMs = now + (st === "ok" ? LIM.DEPTH_POLL_MS : LIM.DEPTH_RETRY_MS);
    if (st === d.reported) return;
    d.reported = st;
    if (st === "ok") this.proto.emit({ part: "depth", ev: "recovered" });
    else if (st === "missing")
      this.proto.emit({ part: "depth", ev: "error", code: "as5600_missing", msg: "no answer from the AS5600 at I2C address 0x36" });
    else this.proto.emit({ part: "depth", ev: "error", code: "i2c_bus", msg: "I2C bus error or timeout (SDA or SCL stuck?)" });
  }

  private tickHome(h: Home, state: boolean, now: number) {
    if (state !== h.candidate) {
      h.candidate = state;
      h.candidateSinceMs = now;
      return;
    }
    if (state !== h.stable && now - h.candidateSinceMs >= LIM.HOME_DEBOUNCE_MS) {
      h.stable = state;
      if (state) h.count++;
    }
  }

  private resetHome() {
    const now = this.hal.nowMs();
    this.advHome.stable = this.advHome.candidate = this.hal.advHomePressed();
    this.advHome.candidateSinceMs = now;
    this.rotHome.stable = this.rotHome.candidate = this.hal.rotHomeActive();
    this.rotHome.candidateSinceMs = now;
  }

  private tickScan() {
    const s = this.scan;
    if (!s.active) return;
    let finished = false;
    for (let n = 0; n < 4 && !finished; n++) {
      const r = this.hal.i2cProbe(s.next);
      if (r === "ack") {
        if (s.found.length < 16) s.found.push(s.next);
      } else if (r === "bus") {
        if (++s.busErrors >= 2) finished = true;
      }
      if (s.next >= 0x77) finished = true;
      else s.next++;
    }
    if (!finished) return;
    s.active = false;
    const doc: Json = { ev: "i2c" };
    doc.id = s.hasId ? s.id : null;
    doc.bus = s.busErrors >= 2 ? "stuck" : "ok";
    doc.found = [...s.found];
    this.proto.emit(doc);
  }

  private tickIdentify(now: number) {
    const id = this.ident;
    if (!id.active) return;
    const phase = Math.floor((now - id.startMs) / 300);
    if (phase >= 10) {
      if (id.led) this.hal.ledSet(false);
      id.led = false;
      id.active = false;
      const doc: Json = { ev: "done" };
      doc.id = id.hasId ? id.id : null;
      doc.what = "identify";
      this.proto.emit(doc);
      return;
    }
    const want = phase % 2 === 0;
    if (want !== id.led) {
      this.hal.ledSet(want);
      id.led = want;
    }
  }

  private tickIdle(now: number) {
    if (this.anyMotion() || this.pulse.active) return;
    if (!this.hal.driversEnabled() && !this.hal.servoAttached()) return;
    if (now - this.lastActiveMs < LIM.IDLE_RELEASE_MS) return;
    this.hal.driversEnable(false);
    this.hal.servoRelease();
    this.proto.emit({ ev: "released", reason: "idle" });
  }

  private tickWatch(now: number) {
    if (!this.watchOn) return;
    if (now < this.watchNextMs) return;
    this.watchNextMs += this.watchPeriodMs;
    if (now >= this.watchNextMs) this.watchNextMs = now + this.watchPeriodMs;
    this.proto.emit(this.fillIo(now));
  }

  // ------------------------------------------------------------ reports
  private static magnetName(d: DepthRaw) {
    if (d.magnet & AS5600_MH) return "strong";
    if (d.magnet & AS5600_ML) return "weak";
    if (d.magnet & AS5600_MD) return "ok";
    return "none";
  }

  private fillPins(): Json {
    const out: Json = {};
    for (const p of ASSIGNED_PINS) out[String(p.gpio)] = this.hal.pinLevel(p.gpio) ? 1 : 0;
    return out;
  }

  private fillIo(now: number): Json {
    const hal = this.hal;
    const doc: Json = { ev: "io", t: now, en: hal.driversEnabled() };
    doc.adv = { mm: r3(advStepsToMm(hal.axisPosition(Axis.Adv))), mv: this.move[0].active };
    doc.rot = { deg: r3(rotStepsToDeg(hal.axisPosition(Axis.Rot))), mv: this.move[1].active };
    let at = "";
    if (this.servo.known) {
      const cur = cround(this.servo.cur);
      if (cur >= servoLogicalMax(this.cfg)) at = "out";
      if (cur <= servoLogicalMin(this.cfg)) at = "in";
    }
    doc.servo = { on: hal.servoAttached(), us: hal.servoPhysUs(), mv: this.servo.slewing, at };
    doc.advHome = { raw: hal.advHomeRaw() ? 1 : 0, on: hal.advHomePressed(), n: this.advHome.count };
    doc.rotHome = { raw: hal.rotHomeRaw() ? 1 : 0, on: hal.rotHomeActive(), n: this.rotHome.count };
    const raw = hal.forceRaw();
    const f = this.force;
    doc.force = {
      ok: f.ok,
      raw,
      val: hal.forceSign() * (raw - f.tareRaw),
      noise: this.forceNoise(),
      sps: f.sps,
      rail: f.ok && (raw >= 8388607 || raw <= -8388608),
    };
    const d = this.depth;
    const dok = d.polled && d.last.status === "ok";
    doc.depth = {
      ok: dok,
      mag: dok ? SimFirmware.magnetName(d.last) : "none",
      raw: dok ? d.last.raw : 0,
      deg: r3(hal.depthCounts() * KIN.AS5600_DEG_PER_COUNT),
      agc: dok ? d.last.agc : 0,
    };
    if (this.pulse.active) doc.pulse = hal.pulsePin();
    if (this.debugOn) doc.pins = this.fillPins();
    return doc;
  }

  private emitCfg(c: Cmd | null) {
    const doc: Json = { ev: "cfg" };
    if (c) Proto.setId(doc, c);
    doc.saved = configEquals(this.cfg, this.savedCfg);
    doc.cfg = cloneConfig(this.cfg);
    this.proto.emit(doc);
  }

  // ------------------------------------------------------------ commands
  private cmdHello(c: Cmd) {
    const doc: Json = { ev: "hello" };
    Proto.setId(doc, c);
    Object.assign(doc, {
      fw: FW_VERSION,
      proto: PROTO_VERSION,
      mode: "bench",
      board: "esp32-s3",
      reset: this.hal.resetReason(),
      uptime: this.hal.nowMs() - this.bootMs,
    });
    this.proto.emit(doc);
    this.proto.ack(c);
  }

  private cmdCfgGet(c: Cmd) {
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdCfgSet(c: Cmd) {
    const key = getString(c.args, "key");
    const value = c.args.value;
    if (!key || isNull(value)) {
      this.proto.err(c, "bad_arg", 'needs "key" (string) and "value"');
      return;
    }
    if (this.anyMotion() || this.pulse.active) {
      this.proto.err(c, "busy", "something is moving: stop first");
      return;
    }
    const next = cloneConfig(this.cfg);
    switch (configSet(next, key, value)) {
      case "unknown_key":
        this.proto.err(c, "unknown_key", "no such config key");
        return;
      case "bad_type":
        this.proto.err(c, "bad_arg", "wrong type for this key");
        return;
      case "out_of_range":
        this.proto.err(c, "out_of_range", "servo pulses must stay in 600..2400 us with minUs + 50 <= maxUs");
        return;
      case "ok":
        break;
    }
    const enableChanged = next.invert.enable !== this.cfg.invert.enable;
    const servoChanged =
      next.invert.servo !== this.cfg.invert.servo || next.servo.minUs !== this.cfg.servo.minUs || next.servo.maxUs !== this.cfg.servo.maxUs;
    const homeChanged = next.invert.advHome !== this.cfg.invert.advHome || next.invert.rotHome !== this.cfg.invert.rotHome;
    this.cfg = next;
    if (enableChanged) this.hal.driversEnable(false);
    if (servoChanged) {
      this.hal.servoRelease();
      if (this.servo.known) {
        this.servo.cur = this.servo.tgt = servoClampLogical(this.cfg, servoPhysToLogical(this.cfg, this.hal.servoPhysUs()));
      }
    }
    if (homeChanged) this.resetHome();
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdCfgSave(c: Cmd) {
    if (this.anyMotion()) {
      this.proto.err(c, "busy", "something is moving: stop first");
      return;
    }
    if (!this.store.save(configSerialize(this.cfg))) {
      this.proto.err(c, "store", "could not write the config to flash");
      return;
    }
    this.savedCfg = cloneConfig(this.cfg);
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdCfgReset(c: Cmd) {
    if (this.anyMotion() || this.pulse.active) {
      this.proto.err(c, "busy", "something is moving: stop first");
      return;
    }
    this.cfg = defaultConfig();
    this.hal.driversEnable(false);
    this.hal.servoRelease();
    this.servo = newServo();
    this.resetHome();
    if (!this.store.clear()) {
      this.proto.err(c, "store", "could not erase the stored config");
      return;
    }
    this.savedCfg = cloneConfig(this.cfg);
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdRead(c: Cmd) {
    const doc = this.fillIo(this.hal.nowMs());
    Proto.setId(doc, c);
    this.proto.emit(doc);
    this.proto.ack(c);
  }

  private cmdWatch(c: Cmd) {
    const on = getBool(c.args, "on");
    if (on === null) {
      this.proto.err(c, "bad_arg", 'needs "on" (true or false)');
      return;
    }
    let hz: number = LIM.WATCH_DEFAULT_HZ;
    if (!isNull(c.args.hz)) {
      const h = getNumber(c.args, "hz");
      if (h === null) {
        this.proto.err(c, "bad_arg", '"hz" must be a number');
        return;
      }
      if (h < LIM.WATCH_MIN_HZ || h > LIM.WATCH_MAX_HZ) {
        this.proto.err(c, "out_of_range", '"hz" must be 1..20');
        return;
      }
      hz = h;
    }
    this.watchOn = on;
    this.watchPeriodMs = cround(1000 / hz);
    this.watchNextMs = this.hal.nowMs() + this.watchPeriodMs;
    this.proto.ack(c);
  }

  private cmdIdentify(c: Cmd) {
    this.ident = { active: true, hasId: c.hasId, id: c.id, startMs: this.hal.nowMs(), led: true };
    this.hal.ledSet(true);
    this.proto.ack(c);
  }

  private cmdI2cScan(c: Cmd) {
    if (this.scan.active) {
      this.proto.err(c, "busy", "an I2C scan is already running");
      return;
    }
    this.scan = newScan();
    this.scan.active = true;
    this.scan.hasId = c.hasId;
    this.scan.id = c.id;
    this.scan.next = 0x08;
    this.proto.ack(c);
  }

  private cmdEnable(c: Cmd) {
    const on = getBool(c.args, "on");
    if (on === null) {
      this.proto.err(c, "bad_arg", 'needs "on" (true or false)');
      return;
    }
    if (this.pulse.active) {
      this.proto.err(c, "busy", "a pin is being pulsed: turn the pulse off first");
      return;
    }
    if (this.move[0].active || this.move[1].active) {
      this.proto.err(c, "busy", "a motor is moving: use stop");
      return;
    }
    this.hal.driversEnable(on);
    this.touch(this.hal.nowMs());
    this.proto.ack(c);
  }

  private cmdAxis(c: Cmd, a: Axis) {
    const adv = a === Axis.Adv;
    const dir = getString(c.args, "dir");
    let sign = 0;
    if (dir !== null) {
      if (adv) {
        if (dir === "toward") sign = 1;
        if (dir === "away") sign = -1;
      } else {
        if (dir === "plus") sign = 1;
        if (dir === "minus") sign = -1;
      }
    }
    if (sign === 0) {
      this.proto.err(c, "bad_arg", adv ? '"dir" must be "toward" or "away" (from the phantom)' : '"dir" must be "plus" or "minus" (theta)');
      return;
    }
    const amount = getNumber(c.args, adv ? "mm" : "deg");
    if (amount === null) {
      this.proto.err(c, "bad_arg", adv ? 'needs "mm" (a number)' : 'needs "deg" (a number)');
      return;
    }
    const maxAmount = adv ? LIM.ADV_MAX_MM_PER_CMD : LIM.ROT_MAX_DEG_PER_CMD;
    if (!(amount > 0) || amount > maxAmount) {
      this.proto.err(
        c,
        "out_of_range",
        adv ? "one advance command moves more than 0 and at most 10 mm" : "one rotation command moves more than 0 and at most 45 deg",
      );
      return;
    }
    const maxSpeed = adv ? LIM.ADV_MAX_SPEED_MM_S : LIM.ROT_MAX_SPEED_DEG_S;
    let speed: number = adv ? LIM.ADV_DEFAULT_SPEED_MM_S : LIM.ROT_DEFAULT_SPEED_DEG_S;
    if (!isNull(c.args.speed)) {
      const s = getNumber(c.args, "speed");
      if (s === null) {
        this.proto.err(c, "bad_arg", '"speed" must be a number');
        return;
      }
      if (!(s > 0) || s > maxSpeed) {
        this.proto.err(c, "out_of_range", adv ? '"speed" must be above 0 and at most 5 mm/s' : '"speed" must be above 0 and at most 30 deg/s');
        return;
      }
      speed = s;
    }
    const perUnit = adv ? KIN.ADV_STEPS_PER_MM : KIN.ROT_STEPS_PER_DEG;
    const steps = sign * (adv ? advMmToSteps(amount) : rotDegToSteps(amount));
    if (steps === 0) {
      this.proto.err(c, "out_of_range", "smaller than one microstep");
      return;
    }
    if (this.anyMotion() || this.pulse.active) {
      this.proto.err(c, "busy", "another action is still running");
      return;
    }
    if (adv && sign < 0 && this.hal.advHomePressed()) {
      this.proto.err(c, "home_pressed", "the advance home input reads pressed: not moving further away from the phantom");
      return;
    }
    if (!adv) {
      const net = rotStepsToDeg(this.hal.axisPosition(Axis.Rot)) + sign * amount;
      if (Math.abs(net) > LIM.ROT_WIND_LIMIT_DEG) {
        this.proto.err(c, "wind_limit", "that would wind the shaft past 370 deg from where it started: turn it back, or send bench.zero");
        return;
      }
    }
    let sps = cround(speed * perUnit);
    if (sps < 1) sps = 1;
    const cap = Hal.axisMaxStepsPerSec(a);
    if (sps > cap) sps = cap;
    const accelUnits = adv ? LIM.ADV_ACCEL_MM_S2 : LIM.ROT_ACCEL_DEG_S2;

    const now = this.hal.nowMs();
    const m = newMove();
    this.move[a] = m;
    m.active = true;
    m.hasId = c.hasId;
    m.id = c.id;
    m.steps = steps;
    m.sps = sps;
    m.accel = cround(accelUnits * perUnit);
    m.homeAtStart = adv && this.hal.advHomePressed();
    if (this.hal.driversEnabled()) {
      m.startAtMs = now;
    } else {
      this.hal.driversEnable(true);
      m.startAtMs = now + LIM.ENABLE_SETTLE_MS;
    }
    this.touch(now);
    this.proto.ack(c);
  }

  private cmdServoAttach(c: Cmd) {
    let us = 0;
    const hasUs = !isNull(c.args.us);
    if (hasUs) {
      const v = getNumber(c.args, "us");
      if (v === null) {
        this.proto.err(c, "bad_arg", '"us" must be a number');
        return;
      }
      if (v < LIM.SERVO_HARD_MIN_US || v > LIM.SERVO_HARD_MAX_US) {
        this.proto.err(c, "out_of_range", '"us" must be 600..2400');
        return;
      }
      us = v;
    }
    if (this.servo.slewing) {
      this.proto.err(c, "busy", "the servo is moving");
      return;
    }
    if (this.hal.servoAttached() && hasUs) {
      this.proto.err(c, "busy", "already attached: release the servo first to restart it at another pulse");
      return;
    }
    if (!this.hal.servoAttached()) {
      let start: number;
      if (hasUs) start = servoPhysToLogical(this.cfg, cround(us));
      else if (this.servo.known) start = cround(this.servo.cur);
      else start = servoPhysToLogical(this.cfg, this.cfg.servo.startUs);
      const applied = this.hal.servoWrite(start);
      this.servo.cur = this.servo.tgt = applied;
      this.servo.lastWritten = applied;
      this.servo.known = true;
    }
    this.touch(this.hal.nowMs());
    this.proto.ack(c, { us: this.hal.servoPhysUs() });
  }

  private cmdServo(c: Cmd) {
    const dir = getString(c.args, "dir");
    let sign = 0;
    if (dir === "out") sign = 1;
    if (dir === "in") sign = -1;
    if (sign === 0) {
      this.proto.err(c, "bad_arg", '"dir" must be "out" or "in"');
      return;
    }
    const deg = getNumber(c.args, "deg");
    if (deg === null) {
      this.proto.err(c, "bad_arg", 'needs "deg" (a number)');
      return;
    }
    if (!(deg > 0) || deg > LIM.SERVO_MAX_DEG_PER_CMD) {
      this.proto.err(c, "out_of_range", "one servo command moves more than 0 and at most 5 deg");
      return;
    }
    if (!this.hal.servoAttached() || !this.servo.known) {
      this.proto.err(c, "not_attached", "send bench.servo.attach first (the servo will jump to its start position)");
      return;
    }
    if (this.anyMotion() || this.pulse.active) {
      this.proto.err(c, "busy", "another action is still running");
      return;
    }
    const want = this.servo.cur + sign * deg * KIN.SERVO_US_PER_DEG;
    const tgt = servoClampLogical(this.cfg, cround(want));
    if (Math.abs(tgt - this.servo.cur) < 0.5) {
      this.proto.err(c, "servo_limit", sign > 0 ? 'already at the "tip out" limit' : 'already at the "tip back in" limit');
      return;
    }
    const now = this.hal.nowMs();
    Object.assign(this.servo, { tgt, slewing: true, hasId: c.hasId, id: c.id, lastMs: now });
    this.touch(now);
    this.proto.ack(c);
  }

  private cmdServoMark(c: Cmd) {
    const which = getString(c.args, "limit");
    const out = which === "out";
    const inn = which === "in";
    if (!out && !inn) {
      this.proto.err(c, "bad_arg", '"limit" must be "out" or "in"');
      return;
    }
    if (!this.hal.servoAttached() || !this.servo.known) {
      this.proto.err(c, "not_attached", "attach and position the servo first");
      return;
    }
    if (this.servo.slewing) {
      this.proto.err(c, "busy", "the servo is moving");
      return;
    }
    const phys = this.hal.servoPhysUs();
    const next = cloneConfig(this.cfg);
    const physIsMax = out !== this.cfg.invert.servo;
    if (physIsMax) {
      if (next.servo.minUs + LIM.SERVO_MIN_SPAN_US > phys) {
        this.proto.err(c, "out_of_range", "the two limits must be at least 50 us apart");
        return;
      }
      next.servo.maxUs = phys;
    } else {
      if (phys + LIM.SERVO_MIN_SPAN_US > next.servo.maxUs) {
        this.proto.err(c, "out_of_range", "the two limits must be at least 50 us apart");
        return;
      }
      next.servo.minUs = phys;
    }
    if (out) next.servo.outSet = true;
    else next.servo.inSet = true;
    this.cfg = next;
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdServoClear(c: Cmd) {
    if (this.servo.slewing) {
      this.proto.err(c, "busy", "the servo is moving");
      return;
    }
    this.cfg.servo.minUs = LIM.SERVO_HARD_MIN_US;
    this.cfg.servo.maxUs = LIM.SERVO_HARD_MAX_US;
    this.cfg.servo.inSet = false;
    this.cfg.servo.outSet = false;
    this.emitCfg(c);
    this.proto.ack(c);
  }

  private cmdServoRelease(c: Cmd) {
    if (this.servo.slewing) {
      this.servo.slewing = false;
      this.servo.tgt = this.servo.cur;
    }
    this.hal.servoRelease();
    this.proto.ack(c);
  }

  private cmdTare(c: Cmd) {
    const f = this.force;
    if (!f.ok) {
      this.proto.err(c, "not_ready", "the HX711 is not delivering samples");
      return;
    }
    if (f.tareActive) {
      this.proto.err(c, "busy", "a tare is already running");
      return;
    }
    Object.assign(f, {
      tareActive: true,
      tareHasId: c.hasId,
      tareId: c.id,
      tareSum: 0,
      tareN: 0,
      tareDeadlineMs: this.hal.nowMs() + LIM.TARE_TIMEOUT_MS,
    });
    this.proto.ack(c);
  }

  private cmdZero(c: Cmd) {
    if (this.anyMotion()) {
      this.proto.err(c, "busy", "something is moving: stop first");
      return;
    }
    this.hal.axisZero(Axis.Adv);
    this.hal.axisZero(Axis.Rot);
    this.hal.depthZero();
    this.advHome.count = 0;
    this.rotHome.count = 0;
    this.proto.ack(c);
  }

  private cmdDebug(c: Cmd) {
    const on = getBool(c.args, "on");
    if (on === null) {
      this.proto.err(c, "bad_arg", 'needs "on" (true or false)');
      return;
    }
    if (!on) this.endPulse("off");
    this.debugOn = on;
    this.proto.ack(c);
  }

  private cmdPins(c: Cmd) {
    const doc: Json = { ev: "pins" };
    Proto.setId(doc, c);
    doc.pins = ASSIGNED_PINS.map((p) => ({ gpio: p.gpio, net: p.net, dir: p.dir, pulse: p.pulse, level: this.hal.pinLevel(p.gpio) ? 1 : 0 }));
    this.proto.emit(doc);
    this.proto.ack(c);
  }

  private cmdPulse(c: Cmd) {
    const on = getBool(c.args, "on");
    if (on === null) {
      this.proto.err(c, "bad_arg", 'needs "on" (true or false)');
      return;
    }
    if (!on) {
      this.endPulse("off");
      this.proto.ack(c);
      return;
    }
    const gpioNum = getNumber(c.args, "gpio");
    if (gpioNum === null || gpioNum !== Math.floor(gpioNum)) {
      this.proto.err(c, "bad_arg", 'needs "gpio" (a whole number)');
      return;
    }
    if (!this.debugOn) {
      this.proto.err(c, "debug_off", "turn debug mode on first (bench.debug)");
      return;
    }
    const info = gpioNum >= 0 && gpioNum < 64 ? findPin(gpioNum) : undefined;
    if (!info) {
      this.proto.err(c, "bad_pin", "not one of the 12 assigned pins");
      return;
    }
    if (!info.pulse) {
      this.proto.err(
        c,
        "bad_pin",
        info.gpio === PINS.SERVO_PWM
          ? "the servo signal is not pulsed: a long pulse would drive the servo to an end stop"
          : "this pin is an input or the shared I2C bus",
      );
      return;
    }
    if (this.pulse.active) {
      this.proto.err(c, "busy", "another pin is being pulsed");
      return;
    }
    if (this.anyMotion() || this.hal.driversEnabled()) {
      this.proto.err(c, "busy", "release the motors first (stop)");
      return;
    }
    if (!this.hal.pulseBegin(info.gpio)) {
      this.proto.err(c, "fault", "could not take over the pin");
      return;
    }
    const now = this.hal.nowMs();
    this.pulse = { active: true, hasId: c.hasId, id: c.id, level: false, startMs: now, nextToggleMs: now + LIM.PULSE_HALF_PERIOD_MS };
    this.touch(now);
    this.proto.ack(c);
  }
}
