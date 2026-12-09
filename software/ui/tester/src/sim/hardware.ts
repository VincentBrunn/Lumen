// SimHardware: the pretend bench under SimFirmware. It implements the raw HAL (pin levels, step pulses, servo
// pulses, HX711 and AS5600 reads) from a small physical model of the machine, with faults you can inject per part.
//
// Two layers of "what the wires say":
//   1. Physics + faults: the carriage, the shaft, the servo horn, the hand on the switch, the push on the tip, and
//      what each fault does to them (a reversed motor turns the other way, a dead one does nothing, ...).
//   2. Knobs: the low-level overrides the shared protocol fixtures use (`adv_home_raw`, `hx_raw`, ...). A knob that
//      is set wins over the physics for that one signal.
//
// With no faults, no knobs and no hand, the board is in the "bench default state" of docs/bench/protocol.md:
// both home pins low, HX711 raw exactly 84000 at 80 samples/s, AS5600 raw 1000 with the magnet detected.
import { KIN, PINS } from "../board/protocol";
import { AS5600_MD, AS5600_MH, AS5600_ML, Axis, type DepthRaw, type I2cProbe, type RawHal } from "./firmware";

// ------------------------------------------------------------------ faults
/** The parts the page has a card for, that a fault can be injected into. */
export const SIM_PARTS = ["board", "enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth"] as const;
export type SimPart = (typeof SIM_PARTS)[number];

export type FaultKind = "reversed" | "dead" | "splitCoil" | "stuck" | "noisy" | "notReady" | "railed" | "missing" | "busStuck" | "noMagnet";

/** Which faults each part can have, and what each one models (shown in the sim's fault panel). */
export const PART_FAULTS: { [P in SimPart]: { kind: FaultKind; label: string }[] } = {
  board: [{ kind: "dead", label: "RGB LED never lights (wrong LED pin or board revision)" }],
  enable: [
    { kind: "reversed", label: "EN polarity reversed: motors lock when released" },
    { kind: "dead", label: "Drivers never energise (no 12 V, EN not wired, RST-SLP jumper missing)" },
  ],
  adv: [
    { kind: "reversed", label: "Advance motor runs the other way (one coil pair swapped)" },
    { kind: "dead", label: "Advance motor unplugged: no movement, no holding torque" },
    { kind: "splitCoil", label: "Coil pairs split across the connector: buzzes, does not turn" },
  ],
  rot: [
    { kind: "reversed", label: "Rotation motor runs the other way (one coil pair swapped)" },
    { kind: "dead", label: "Rotation motor unplugged: no movement, no holding torque" },
    { kind: "splitCoil", label: "Coil pairs split across the connector: buzzes, does not turn" },
  ],
  servo: [
    { kind: "reversed", label: "Servo mounted the other way: larger pulse pulls the tip in" },
    { kind: "dead", label: "Servo gets no power or no signal: does not move" },
  ],
  advHome: [
    { kind: "reversed", label: "Switch wired on NO instead of NC: reads backwards" },
    { kind: "dead", label: "Input shorted low: never changes" },
    { kind: "stuck", label: "Wire broken or switch stuck: always reads pressed" },
  ],
  rotHome: [
    { kind: "reversed", label: "Sensor output inverted: reads backwards" },
    { kind: "dead", label: "Sensor unpowered: never changes" },
    { kind: "stuck", label: "Output stuck high: always reads active" },
  ],
  force: [
    { kind: "reversed", label: "Load cell A+ and A- swapped: counts fall when pushed" },
    { kind: "dead", label: "Bar not loaded by the tip: counts never change" },
    { kind: "noisy", label: "Noisy reading (loose E-/A- wire, no common ground)" },
    { kind: "notReady", label: "HX711 not ready: DOUT never goes low (no power, DOUT/SCK swapped)" },
    { kind: "railed", label: "Input floating: reading sits at full scale" },
  ],
  depth: [
    { kind: "reversed", label: "Magnet or chip the other way round: counts fall as the tip goes out" },
    { kind: "dead", label: "Magnet slipped on the axle: counts never change" },
    { kind: "noisy", label: "Jittery reading (magnet off centre)" },
    { kind: "missing", label: "AS5600 not on the I2C bus (unplugged, SDA/SCL swapped)" },
    { kind: "busStuck", label: "I2C bus stuck: SDA or SCL held low" },
    { kind: "noMagnet", label: "No magnet detected (too far from the chip)" },
  ],
};

export type FaultMap = { [P in SimPart]?: FaultKind | null };

/** Low-level overrides; the shared fixtures' knob names. */
export interface Knobs {
  adv_home_raw?: boolean;
  rot_home_raw?: boolean;
  as5600_missing?: boolean;
  i2c_stuck?: boolean;
  hx711_not_ready?: boolean;
  hx_raw?: number;
  as5600_raw?: number;
  as5600_magnet?: "ok" | "weak" | "strong" | "none";
}
export const KNOB_NAMES: readonly (keyof Knobs)[] = [
  "adv_home_raw",
  "rot_home_raw",
  "as5600_missing",
  "i2c_stuck",
  "hx711_not_ready",
  "hx_raw",
  "as5600_raw",
  "as5600_magnet",
];

// ----------------------------------------------------------------- physics
/** Physical constants of the pretend machine. Estimates, chosen so the bench cards behave plausibly. */
export const SIM_PHYS = {
  /** Carriage travel: the advance home switch sits at 0 (the "away from phantom" end, assumed), the far end at 150. */
  ADV_TRAVEL_MM: 150,
  /** The carriage can push this far past the switch before it hits the hard stop. */
  ADV_OVERTRAVEL_MM: 2,
  ADV_START_MM: 30,
  /** Shaft angle where the vane sits in the slot sensor, and half the width of the slot window. */
  ROT_VANE_DEG: 0,
  ROT_VANE_HALF_WIDTH_DEG: 4,
  ROT_START_DEG: 180,
  /** Servo horn angle (degrees, + = tip out) where the rack hits its ends. */
  RACK_IN_DEG: -40,
  RACK_OUT_DEG: 45,
  /** HX711 counts at rest and per newton on the tip (nominal). */
  HX_REST: 84000,
  HX_COUNTS_PER_N: 20000,
  HX_NOISE_PP: 3000,
  AS5600_REST: 1000,
  /** AS5600 gain with a well-placed magnet, and its top. The board runs the chip on 3.3 V, where the AGC range is
   *  0 to 128 (0 to 255 only on 5 V, datasheet AGC register). */
  AS5600_AGC: 64,
  AS5600_AGC_MAX: 128,
  AS5600_NOISE_PP: 6,
  HX_PERIOD_MS: 12.5,
} as const;

/** Things a person does at the bench with their hands. */
export interface Hand {
  /** Holding the advance home lever switch down. */
  advSwitch: boolean;
  /** Holding a card in the rotation slot sensor (or turning the vane into it). */
  rotVane: boolean;
  /** Pushing on the tip, newtons. */
  tipPushN: number;
}

export type MotorFeel = "free" | "holding" | "buzzing" | "turning";

/** What you would see and feel at the bench right now. */
export interface PhysicalState {
  t: number;
  led: boolean;
  /** The drivers are really energised (from the EN pin level, after the enable fault). */
  driversLive: boolean;
  adv: { mm: number; feel: MotorFeel; atHardStop: boolean };
  rot: { deg: number; feel: MotorFeel };
  servo: { pulses: boolean; hornDeg: number; stalled: boolean };
  advSwitchPressed: boolean;
  vaneInSlot: boolean;
  tipPushN: number;
}

interface Stepper {
  pos: number;
  target: number;
  v: number;
  sps: number;
  accel: number;
  moving: boolean;
  lastPos: number;
  buzzing: boolean;
}
const newStepper = (): Stepper => ({ pos: 0, target: 0, v: 0, sps: 0, accel: 0, moving: false, lastPos: 0, buzzing: false });

/** Small seeded PRNG (mulberry32) so noisy faults are repeatable in tests. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SimHardware implements RawHal {
  now = 0;
  faults: FaultMap = {};
  knobs: Knobs = {};
  hand: Hand = { advSwitch: false, rotVane: false, tipPushN: 0 };
  resetReason = "poweron";

  // physical truth (survives a firmware reboot)
  carriageMm: number = SIM_PHYS.ADV_START_MM;
  shaftDeg: number = SIM_PHYS.ROT_START_DEG;
  hornDeg = 0;

  // electronics (cleared by a reboot)
  private enPinHigh = true;
  private levels = new Map<number, boolean>();
  private stepper: [Stepper, Stepper] = [newStepper(), newStepper()];
  private servoOn = false;
  private servoUs = 0;
  private led = false;
  private pulsePin = -1;
  private hxNextMs = 0;
  private random = rng(571);

  /** Power-on: every output back to its reset state. The machine stays where it physically is. */
  resetElectronics(reason = "poweron") {
    this.resetReason = reason;
    this.enPinHigh = true; // modelled as released. Rev C (no R4): the real carriers pull EN low, so the drivers hold for the few ms until the firmware's first write
    this.levels.clear();
    this.stepper = [newStepper(), newStepper()];
    this.servoOn = false;
    this.servoUs = 0;
    this.led = false;
    this.pulsePin = -1;
    this.hxNextMs = this.now;
  }

  setFault(part: SimPart, kind: FaultKind | null) {
    if (kind && !PART_FAULTS[part].some((f) => f.kind === kind)) throw new Error(`fault "${kind}" does not apply to ${part}`);
    this.faults = { ...this.faults, [part]: kind };
  }
  fault(part: SimPart): FaultKind | null {
    return this.faults[part] ?? null;
  }

  applyKnobs(k: Record<string, unknown>) {
    for (const [name, v] of Object.entries(k)) {
      if (!(KNOB_NAMES as readonly string[]).includes(name)) throw new Error(`unknown knob: ${name}`);
      if (name === "as5600_magnet" && !["ok", "weak", "strong", "none"].includes(v as string)) throw new Error(`bad as5600_magnet: ${String(v)}`);
      (this.knobs as Record<string, unknown>)[name] = v;
    }
  }

  // ------------------------------------------------------------ time
  advance(ms: number) {
    for (let i = 0; i < ms; i++) this.step1ms();
  }

  private step1ms() {
    this.now += 1;
    const live = this.driversLive();
    for (const a of [Axis.Adv, Axis.Rot]) {
      const s = this.stepper[a];
      s.lastPos = s.pos;
      if (s.moving) runStepper(s, 0.001);
      const dSteps = s.pos - s.lastPos;
      const part = a === Axis.Adv ? "adv" : "rot";
      const f = this.fault(part);
      s.buzzing = live && s.moving && f === "splitCoil";
      if (!live || dSteps === 0 || f === "dead" || f === "splitCoil") continue;
      const sign = f === "reversed" ? -1 : 1;
      if (a === Axis.Adv) {
        const next = this.carriageMm + (sign * dSteps) / KIN.ADV_STEPS_PER_MM;
        this.carriageMm = Math.min(SIM_PHYS.ADV_TRAVEL_MM, Math.max(-SIM_PHYS.ADV_OVERTRAVEL_MM, next));
      } else {
        this.shaftDeg += (sign * dSteps) / KIN.ROT_STEPS_PER_DEG;
      }
    }
    // The servo horn follows its pulse at once (the firmware already limits the slew to about 30 deg/s).
    if (this.servoOn && this.fault("servo") !== "dead") {
      const want = this.servoHornFromPulse(this.servoUs);
      this.hornDeg = Math.min(SIM_PHYS.RACK_OUT_DEG, Math.max(SIM_PHYS.RACK_IN_DEG, want));
    }
  }

  private servoHornFromPulse(us: number) {
    const deg = (us - 1500) / KIN.SERVO_US_PER_DEG;
    return this.fault("servo") === "reversed" ? -deg : deg;
  }

  /** EN low energises the A4988s; the enable faults change that. */
  driversLive() {
    const f = this.fault("enable");
    if (f === "dead") return false;
    if (this.pulsePin === PINS.DRV_EN) return f === "reversed" ? this.levelOf(PINS.DRV_EN) : !this.levelOf(PINS.DRV_EN);
    return f === "reversed" ? this.enPinHigh : !this.enPinHigh;
  }

  private levelOf(gpio: number) {
    return this.levels.get(gpio) ?? false;
  }

  // ------------------------------------------------------------ physical view
  advSwitchPressed() {
    return this.hand.advSwitch || this.carriageMm <= 0;
  }
  vaneInSlot() {
    if (this.hand.rotVane) return true;
    const d = (((this.shaftDeg - SIM_PHYS.ROT_VANE_DEG) % 360) + 540) % 360 - 180;
    return Math.abs(d) <= SIM_PHYS.ROT_VANE_HALF_WIDTH_DEG;
  }

  physical(): PhysicalState {
    const live = this.driversLive();
    const feel = (a: Axis): MotorFeel => {
      const s = this.stepper[a];
      const f = this.fault(a === Axis.Adv ? "adv" : "rot");
      if (!live || f === "dead") return "free";
      if (f === "splitCoil") return s.moving ? "buzzing" : "holding";
      return s.moving ? "turning" : "holding";
    };
    const wantHorn = this.servoHornFromPulse(this.servoUs);
    return {
      t: this.now,
      led: this.led && this.fault("board") !== "dead",
      driversLive: live,
      adv: { mm: this.carriageMm, feel: feel(Axis.Adv), atHardStop: this.carriageMm <= -SIM_PHYS.ADV_OVERTRAVEL_MM || this.carriageMm >= SIM_PHYS.ADV_TRAVEL_MM },
      rot: { deg: this.shaftDeg, feel: feel(Axis.Rot) },
      servo: {
        pulses: this.servoOn && this.fault("servo") !== "dead",
        hornDeg: this.hornDeg,
        stalled: this.servoOn && this.fault("servo") !== "dead" && (wantHorn > SIM_PHYS.RACK_OUT_DEG || wantHorn < SIM_PHYS.RACK_IN_DEG),
      },
      advSwitchPressed: this.advSwitchPressed(),
      vaneInSlot: this.vaneInSlot(),
      tipPushN: this.hand.tipPushN,
    };
  }

  // ------------------------------------------------------------ RawHal
  nowMs() {
    return this.now;
  }
  rawEnablePin(high: boolean) {
    this.enPinHigh = high;
    this.levels.set(PINS.DRV_EN, high);
  }
  rawAxisMove(a: Axis, steps: number, sps: number, accel: number) {
    const s = this.stepper[a];
    s.target = Math.round(s.pos) + steps;
    s.sps = sps;
    s.accel = accel;
    if (!s.moving) s.v = 0;
    s.moving = steps !== 0;
    this.levels.set(a === Axis.Adv ? PINS.ADV_DIR : PINS.ROT_DIR, steps > 0);
    return true;
  }
  rawAxisStop(a: Axis) {
    const s = this.stepper[a];
    s.pos = Math.round(s.pos);
    s.target = s.pos;
    s.v = 0;
    s.moving = false;
  }
  rawAxisMoving(a: Axis) {
    return this.stepper[a].moving;
  }
  rawAxisPosition(a: Axis) {
    return Math.round(this.stepper[a].pos);
  }
  rawAxisSetPosition(a: Axis, pos: number) {
    const s = this.stepper[a];
    s.pos = s.target = s.lastPos = pos;
    s.v = 0;
    s.moving = false;
  }
  rawServoAttach() {
    this.servoOn = true;
  }
  rawServoWriteUs(us: number) {
    this.servoUs = us;
  }
  rawServoDetach() {
    this.servoOn = false;
  }

  private hxNotReady() {
    return this.knobs.hx711_not_ready ?? this.fault("force") === "notReady";
  }
  rawForceReady() {
    if (this.hxNotReady()) return false;
    return this.now >= this.hxNextMs;
  }
  rawForceRead() {
    // 80 samples/s: the next sample is due 12.5 ms after the last one was due (so reads land at 12/13 ms steps).
    this.hxNextMs += SIM_PHYS.HX_PERIOD_MS;
    if (this.hxNextMs <= this.now) this.hxNextMs = this.now + SIM_PHYS.HX_PERIOD_MS;
    const f = this.fault("force");
    if (f === "railed") return 8388607;
    let v = this.knobs.hx_raw ?? SIM_PHYS.HX_REST;
    if (f !== "dead") v += (f === "reversed" ? -1 : 1) * Math.round(this.hand.tipPushN * SIM_PHYS.HX_COUNTS_PER_N);
    if (f === "noisy") v += Math.round((this.random() - 0.5) * SIM_PHYS.HX_NOISE_PP);
    return Math.max(-8388608, Math.min(8388607, v));
  }

  private i2cStuck() {
    return this.knobs.i2c_stuck ?? this.fault("depth") === "busStuck";
  }
  private as5600Missing() {
    return this.knobs.as5600_missing ?? this.fault("depth") === "missing";
  }
  rawDepthRead(): DepthRaw {
    if (this.i2cStuck()) return { status: "bus", raw: 0, magnet: 0, agc: 0 };
    if (this.as5600Missing()) return { status: "missing", raw: 0, magnet: 0, agc: 0 };
    const f = this.fault("depth");
    let raw: number;
    if (this.knobs.as5600_raw !== undefined) raw = this.knobs.as5600_raw;
    else {
      // With the magnet slipped (dead) or missing (noMagnet) the angle does not follow the pinion.
      const counts = f === "dead" || f === "noMagnet" ? 0 : Math.round((this.hornDeg * 4096) / 360) * (f === "reversed" ? -1 : 1);
      raw = SIM_PHYS.AS5600_REST + counts;
      if (f === "noisy") raw += Math.round((this.random() - 0.5) * SIM_PHYS.AS5600_NOISE_PP);
    }
    let magnet = AS5600_MD;
    const m = this.knobs.as5600_magnet ?? (f === "noMagnet" ? "none" : "ok");
    if (m === "weak") magnet = AS5600_ML;
    else if (m === "strong") magnet = AS5600_MD | AS5600_MH;
    else if (m === "none") magnet = 0;
    return { status: "ok", raw: ((raw % 4096) + 4096) % 4096, magnet, agc: m === "none" ? SIM_PHYS.AS5600_AGC_MAX : SIM_PHYS.AS5600_AGC };
  }
  rawI2cProbe(addr: number): I2cProbe {
    if (this.i2cStuck()) return "bus";
    if (addr === PINS.AS5600_ADDR && !this.as5600Missing()) return "ack";
    return "nack";
  }
  rawLed(on: boolean) {
    this.led = on;
  }
  rawPinLevel(gpio: number) {
    switch (gpio) {
      case PINS.ADV_HOME: {
        if (this.knobs.adv_home_raw !== undefined) return this.knobs.adv_home_raw;
        const f = this.fault("advHome");
        if (f === "stuck") return true;
        if (f === "dead") return false;
        const pressed = this.advSwitchPressed(); // NC switch to GND with a pull-up: HIGH when pressed
        return f === "reversed" ? !pressed : pressed;
      }
      case PINS.ROT_HOME: {
        if (this.knobs.rot_home_raw !== undefined) return this.knobs.rot_home_raw;
        const f = this.fault("rotHome");
        if (f === "stuck") return true;
        if (f === "dead") return false;
        const active = this.vaneInSlot();
        return f === "reversed" ? !active : active;
      }
      case PINS.HX_DOUT:
        // DOUT is high while a conversion runs and goes low when a sample is ready. The firmware reads each sample
        // within one ~1 ms loop pass, and the 25th SCK pulse sends DOUT high again until the next one (12.5 ms at
        // 80/s), so a working HX711 reads high almost every time the pins are sampled. Not ready: high for good.
        if (this.hxNotReady()) return true;
        return !this.rawForceReady();
      case PINS.I2C_SDA:
      case PINS.I2C_SCL:
        return !this.i2cStuck(); // idle high through the pull-ups
      default:
        return this.levelOf(gpio);
    }
  }
  rawResetReason() {
    return this.resetReason;
  }
  rawPulseBegin(gpio: number) {
    this.pulsePin = gpio;
    return true;
  }
  rawPulseWrite(gpio: number, high: boolean) {
    this.levels.set(gpio, high);
  }
  rawPulseEnd(gpio: number) {
    if (this.pulsePin === gpio) this.pulsePin = -1;
  }
}

/** One time slice of a trapezoidal move (FastAccelStepper-like: accelerate, cruise, decelerate; stop is instant). */
function runStepper(s: Stepper, dt: number) {
  const left = s.target - s.pos;
  const dist = Math.abs(left);
  if (dist < 1e-9) {
    s.pos = s.target;
    s.moving = false;
    s.v = 0;
    return;
  }
  const stopDist = (s.v * s.v) / (2 * s.accel);
  if (stopDist >= dist) s.v = Math.max(s.v - s.accel * dt, s.accel * dt);
  else s.v = Math.min(s.v + s.accel * dt, s.sps);
  const step = s.v * dt;
  if (step >= dist) {
    s.pos = s.target;
    s.moving = false;
    s.v = 0;
  } else {
    s.pos += Math.sign(left) * step;
  }
}

