// BleSource: the ESP32 over Web Bluetooth (Nordic UART Service), speaking the text commands of
// firmware/ble_full/ble_full.ino (repository root). Same DataSource interface as the simulator, so every screen
// and the ScanController work unchanged. Chrome only (Web Bluetooth).
//
// One command is in flight at a time (the firmware keeps one pending command and answers "busy" to a
// second); "s" (stop) skips the queue. Positions come from the replies ("advance at +12.34 mm"), the
// 10 Hz status line fills in between.
import { createStore } from "zustand/vanilla";
import { analyzeSamples } from "../physics";
import { wrapDeg } from "../geometry";
import type { Axis, DeviceStatus, Limits, PressRaw, Sample } from "../types";
import { AbortedError, DeviceError, INITIAL_STATUS, createEmitter, type DataSource } from "./types";

const NUS = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

/** 15-tooth module-1 pinion (15 mm pitch diameter) on a 12-bit AS5600. */
export const MM_PER_COUNT = (Math.PI * 15) / 4096;
/** Nominal scale until a calibration run: load-cell counts per "nominal N". Only ratios are used for the map. */
export const COUNTS_PER_N = 10000;
/** Rotation the firmware allows per command, and the cable limit. */
const ROT_CHUNK = 90;

export const bleSupported = () => typeof navigator !== "undefined" && "bluetooth" in navigator;

/** One parsed status line (see the header of ble_full.ino). */
export type BleStatus = {
  count: number;
  ms: number;
  rot: number; // net degrees (unwound), not wrapped
  adv: number; // mm
  flags: string;
  enc: number; // raw 0..4095, -1 = no answer
  mag: string;
  load: number | null; // counts from tare
  servo: number; // µs, 0 = limp
  tip: number | null; // counts above the floor
  dir: number; // 1 / -1 learned, 0 not yet
  advSpeed?: number; // mm/s
  rotSpeed?: number; // deg/s
  servoOffset?: number; // µs
  tipMax?: number; // max extension, counts above the floor
};

export type BleSpeeds = { adv: number; rot: number; servo: number };

export type BleView = { raw: BleStatus | null; log: string[]; device: string | null };

// Minimal Web Bluetooth shapes (no @types package in the repo).
type Char = EventTarget & {
  value?: DataView;
  startNotifications(): Promise<Char>;
  writeValue(d: BufferSource): Promise<void>;
  writeValueWithoutResponse?(d: BufferSource): Promise<void>;
};
type Gatt = { connected: boolean; connect(): Promise<Gatt>; disconnect(): void; getPrimaryService(u: string): Promise<{ getCharacteristic(u: string): Promise<Char> }> };
type BtDevice = EventTarget & { name?: string; gatt?: Gatt };
type Bt = { requestDevice(o: unknown): Promise<BtDevice> };

type Waiter = { pred: (l: string) => boolean; resolve: (l: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

export function parseStatus(line: string): BleStatus | null {
  const f = line.split(",");
  if (f[0] !== "S" || f.length < 10) return null;
  const n = (s: string | undefined) => (s === undefined || s === "x" || s === "" ? null : Number(s));
  return {
    count: +f[1],
    ms: +f[2],
    rot: +f[3] / 10,
    adv: +f[4] / 100,
    flags: f[5],
    enc: +f[6],
    mag: f[7],
    load: n(f[8]),
    servo: +f[9],
    tip: n(f[10]),
    dir: n(f[11]) ?? 0,
    advSpeed: f[12] !== undefined ? +f[12] / 10 : undefined,
    rotSpeed: f[13] !== undefined ? +f[13] : undefined,
    servoOffset: f[14] !== undefined ? +f[14] : undefined,
    tipMax: f[15] !== undefined ? +f[15] : undefined,
  };
}

const num = (line: string) => {
  const m = line.match(/[-+]?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
};

export class BleSource implements DataSource {
  readonly kind = "device" as const;
  readonly statusStore = createStore<DeviceStatus>(() => ({ ...INITIAL_STATUS }));
  /** Raw readouts and the reply log, for pages that want more than DeviceStatus. */
  readonly view = createStore<BleView>(() => ({ raw: null, log: [], device: null }));
  speed = 1;
  /** Advance speed sent on connect, mm/s (the board's maximum is 6). */
  advSpeed = 6;
  private dev: BtDevice | null = null;
  private rx: Char | null = null;
  private buf = "";
  private writing: Promise<unknown> = Promise.resolve();
  private queue: Promise<unknown> = Promise.resolve();
  private waiters = new Set<Waiter>();
  private sampleEmitter = createEmitter<Sample>();
  private pressSamples: Sample[] = [];
  private epoch = 0;
  private busy: DeviceStatus["state"] | null = null;
  private adv = 0;
  private rot = 0;

  status() {
    const store = this.statusStore;
    return { subscribe: (fn: (s: DeviceStatus) => void) => store.subscribe(fn), get: () => store.getState() };
  }
  samples() {
    return this.sampleEmitter.observable();
  }
  private set(p: Partial<DeviceStatus>) {
    this.statusStore.setState(p);
  }
  private log(line: string) {
    const log = [...this.view.getState().log, line].slice(-200);
    this.view.setState({ log });
  }

  // ---------- link ----------
  /** Must be called from a user gesture (Chrome shows the device picker). */
  async connect() {
    const bt = (navigator as unknown as { bluetooth?: Bt }).bluetooth;
    if (!bt) throw new DeviceError("NO_WEB_BLUETOOTH", "Bluetooth needs Chrome or Edge on a desktop.");
    this.set({ ...INITIAL_STATUS, link: "connecting" });
    try {
      const dev = await bt.requestDevice({ filters: [{ services: [NUS] }, { namePrefix: "PalpMapper" }], optionalServices: [NUS] });
      this.dev = dev;
      dev.addEventListener("gattserverdisconnected", this.onDisconnect);
      const gatt = await dev.gatt!.connect();
      const svc = await gatt.getPrimaryService(NUS);
      const tx = await svc.getCharacteristic(TX);
      this.rx = await svc.getCharacteristic(RX);
      this.buf = "";
      await tx.startNotifications();
      tx.addEventListener("characteristicvaluechanged", this.onNotify);
      this.view.setState({ device: dev.name ?? "PalpMapper" });
      const first = await this.waitFor((l) => l.startsWith("S,"), 4000);
      const s = parseStatus(first)!;
      this.adv = s.adv;
      this.rot = s.rot;
      this.set({ link: "connected", state: "idle", port: `Bluetooth · ${dev.name ?? "PalpMapper"}`, firmware: "ble_full" });
      // The board boots at 2 mm/s; jogs and Demo moves use whatever was set last.
      await this.request(`va ${this.advSpeed}`, (l) => l.startsWith("advance speed"), 3000, "idle").catch(() => {});
    } catch (e) {
      const err = e instanceof DeviceError ? e : new DeviceError("CONNECT_FAILED", e instanceof Error ? e.message : String(e));
      this.set({ link: "error", error: { code: err.code, msg: err.message } });
      throw err;
    }
  }

  private onDisconnect = () => {
    this.rx = null;
    this.failAll(new DeviceError("PORT_LOST", "Bluetooth link lost. Check the board has power, then reconnect."));
    this.set({ link: "error", state: "error", error: { code: "PORT_LOST", msg: "Bluetooth link lost. Check the board has power, then reconnect." } });
  };

  async disconnect() {
    this.failAll(new AbortedError("Disconnected"));
    this.dev?.removeEventListener("gattserverdisconnected", this.onDisconnect);
    try {
      if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    } catch {
      /* already gone */
    }
    this.dev = null;
    this.rx = null;
    this.set({ ...INITIAL_STATUS });
  }

  private onNotify = (e: Event) => {
    const v = (e.target as Char).value;
    if (!v) return;
    this.buf += new TextDecoder().decode(v);
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (line) this.onLine(line);
    }
  };

  private onLine(line: string) {
    if (line.startsWith("S,")) {
      const s = parseStatus(line);
      if (s) this.onStatus(s);
    } else if (line.startsWith("P,")) {
      const f = line.split(",");
      const smp: Sample = { t: +f[1], d: +f[2] * MM_PER_COUNT, f: Math.abs(+f[3]) / COUNTS_PER_N };
      this.pressSamples.push(smp);
      this.sampleEmitter.emit(smp);
    } else if (!line.startsWith("p,")) this.log(line);
    for (const w of [...this.waiters])
      if (w.pred(line)) {
        clearTimeout(w.timer);
        this.waiters.delete(w);
        w.resolve(line);
      }
  }

  private onStatus(s: BleStatus) {
    this.view.setState({ raw: s });
    if (!this.busy) {
      this.adv = s.adv;
      this.rot = s.rot;
    }
    const has = (c: string) => s.flags.includes(c);
    const cur = this.statusStore.getState();
    this.set({
      x: s.adv,
      theta: wrapDeg(s.rot),
      depth: s.tip !== null ? s.tip * MM_PER_COUNT : 0,
      force: s.load !== null ? Math.abs(s.load) / COUNTS_PER_N : 0,
      homed: { adv: has("A"), rot: has("R"), press: s.tip !== null && s.enc >= 0 },
      state: this.busy ?? (cur.state === "error" ? "error" : "idle"),
    });
  }

  // ---------- requests ----------
  private send(text: string) {
    const rx = this.rx;
    if (!rx) throw new DeviceError("NOT_CONNECTED", "Connect before sending commands.");
    const data = new TextEncoder().encode(text + "\n");
    this.log("> " + text);
    this.writing = this.writing.then(() => (rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(data) : rx.writeValue(data))).catch(() => {});
  }

  private waitFor(pred: (l: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const w: Waiter = {
        pred,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters.delete(w);
          reject(new DeviceError("TIMEOUT", `No reply from the board within ${Math.round(timeoutMs / 1000)} s.`));
        }, timeoutMs),
      };
      this.waiters.add(w);
    });
  }

  /** Send one command and wait for the reply that ends it. Commands queue; "err …" replies reject. */
  private request(cmd: string, done: (l: string) => boolean, timeoutMs: number, state: DeviceStatus["state"] = "moving"): Promise<string> {
    const epoch = this.epoch;
    const run = async () => {
      if (epoch !== this.epoch) throw new AbortedError();
      this.busy = state;
      this.set({ state });
      try {
        const p = this.waitFor((l) => done(l) || (l.startsWith("err") && !l.startsWith("err busy")), timeoutMs);
        this.send(cmd);
        const line = await p;
        if (line.startsWith("err")) throw new DeviceError("DEVICE", line.slice(4));
        return line;
      } finally {
        this.busy = null;
        if (this.statusStore.getState().state !== "error") this.set({ state: "idle" });
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  private failAll(err: Error) {
    this.epoch++;
    for (const w of this.waiters) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    this.waiters.clear();
  }

  // ---------- motion ----------
  private async advBy(mm: number) {
    if (Math.abs(mm) < 0.005) return;
    const l = await this.request(`a ${mm.toFixed(2)}`, (l) => l.startsWith("advance at"), 120000);
    this.adv = num(l);
    if (l.includes("(stopped)")) throw new AbortedError();
    if (l.includes("limit switch")) throw new DeviceError("LIMIT", "The advance limit switch was hit. Home again.");
  }

  private async rotBy(deg: number) {
    let left = deg;
    while (Math.abs(left) > 0.05) {
      const step = Math.max(-ROT_CHUNK, Math.min(ROT_CHUNK, left));
      const before = this.rot;
      const l = await this.request(`r ${step.toFixed(1)}`, (l) => l.startsWith("rotation at"), 60000);
      this.rot = num(l);
      if (l.includes("(stopped)")) throw new AbortedError();
      left -= this.rot - before;
      if (Math.abs(this.rot - before) < 0.05) throw new DeviceError("ROT", "Rotation did not move (cable limit?).");
    }
  }

  async home(axes: Axis[] = ["adv", "rot", "press"]) {
    const raw = this.view.getState().raw;
    if (axes.includes("press") && raw && raw.dir !== 0 && raw.tip !== null && raw.tip > 60) await this.request("kr", (l) => l.startsWith("retracted"), 15000, "homing");
    await this.request("e", (l) => l.startsWith("drivers on"), 3000, "homing");
    const adv = axes.includes("adv"), rot = axes.includes("rot");
    if (adv && rot) await this.request("h", (l) => l.startsWith("rotation homed"), 240000, "homing");
    else if (adv) await this.request("ha", (l) => l.startsWith("advance homed"), 180000, "homing");
    else if (rot) await this.request("hr", (l) => l.startsWith("rotation homed"), 120000, "homing");
    if (adv) this.adv = 1;
    if (rot) this.rot = 0;
    const h = this.statusStore.getState().homed;
    this.set({ homed: { ...h, adv: h.adv || adv, rot: h.rot || rot } });
  }

  async jog(axis: Axis, delta: number) {
    if (axis === "adv") return this.advBy(delta);
    if (axis === "rot") return this.rotBy(delta);
    await this.request(delta > 0 ? "f" : "b", (l) => l.startsWith("servo burst"), 5000, "pressing");
  }

  /** x in mm; theta 0..360 is driven as net rotation 0..360 (the next ring unwinds back through 0). */
  async moveTo(x: number, theta: number) {
    await this.advBy(x - this.adv);
    await this.rotBy(wrapDeg(theta) - this.rot);
  }

  /** Like moveTo, but turns the short way within the ±370° cable limit (Demo screen). */
  async moveToNearest(x: number, theta: number) {
    await this.advBy(x - this.adv);
    const base = wrapDeg(theta);
    const best = [base - 360, base, base + 360].filter((t) => Math.abs(t) <= 355).sort((p, q) => Math.abs(p - this.rot) - Math.abs(q - this.rot))[0] ?? base;
    await this.rotBy(best - this.rot);
  }

  async tare() {
    await this.request("t", (l) => l === "load tared", 4000, "pressing");
  }

  async press(limits: Limits): Promise<PressRaw> {
    this.pressSamples = [];
    const F = Math.max(100, Math.round(limits.maxForce * COUNTS_PER_N));
    const D = Math.max(10, Math.round(limits.maxDepth / MM_PER_COUNT));
    const l = await this.request(`k ${F} ${D}`, (l) => l.startsWith("K,"), 30000, "pressing");
    const [, , , peak, why] = l.split(",");
    if (why === "s") throw new AbortedError();
    const samples = this.pressSamples;
    const a = analyzeSamples(samples);
    return { samples, contactDepth: a.contactDepth, maxDepth: a.maxDepth, peakForce: +peak / COUNTS_PER_N, hitLimit: why === "f" ? "force" : "depth" };
  }

  /** Drive the tip out to `counts` above the floor (default: the board's max extension) and hold. */
  async extend(counts?: number) {
    await this.request(counts === undefined ? "ke" : `ke ${Math.round(counts)}`, (l) => l.startsWith("extended"), 10000, "pressing");
  }

  /** Bring the tip back to just above its power-up position. */
  async retract() {
    await this.request("kr", (l) => l.startsWith("retracted"), 10000, "pressing");
  }

  /** Max extension in counts above the floor; the board saves it. */
  async setMaxExtension(counts: number) {
    await this.request(`km ${Math.round(counts)}`, (l) => l.startsWith("max extension"), 3000, "idle");
  }

  /** Jog speeds and press speed; kept by the board until it resets. */
  async setSpeeds(s: BleSpeeds) {
    await this.request(`va ${s.adv}`, (l) => l.startsWith("advance speed"), 3000, "idle");
    await this.request(`vr ${s.rot}`, (l) => l.startsWith("rotation speed"), 3000, "idle");
    await this.request(`v ${Math.round(s.servo)}`, (l) => l.startsWith("servo offset"), 3000, "idle");
  }

  /** Raw command (bench use). Resolves on the next non-status reply. */
  async command(cmd: string, timeoutMs = 10000) {
    return this.request(cmd, (l) => !/^(S|P|p),/.test(l), timeoutMs, "idle");
  }

  /** Immediate stop. The drivers stay on (position is kept); the servo goes to neutral. */
  async stop() {
    this.failAll(new AbortedError());
    this.queue = Promise.resolve();
    this.busy = null;
    if (this.rx) this.send("s");
    this.set({ state: "idle" });
  }
}
