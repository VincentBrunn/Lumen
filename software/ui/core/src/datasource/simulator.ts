// SimulatorSource: the same DataSource interface as the device, backed by the phantom model.
// Real time at speed 1; faster playback with `speed` (e.g. 50); `Infinity` = no waiting.
import { createStore } from "zustand/vanilla";
import { DEFAULT_PHANTOM, trueRelStiffness } from "../phantom";
import { forceAt, moveDurationS, simulatePress, TIMING } from "../physics";
import { makeRng, type Rng } from "../rng";
import type { Axis, DeviceStatus, Limits, PhantomConfig, PressRaw, Sample } from "../types";
import { AbortedError, DeviceError, INITIAL_STATUS, createEmitter, type DataSource } from "./types";

export const SIM_FIRMWARE = "sim-0.1.0";

export type SimFault = "port-lost" | "axis-fault";

export class SimulatorSource implements DataSource {
  readonly kind = "simulator" as const;
  readonly statusStore = createStore<DeviceStatus>(() => ({ ...INITIAL_STATUS }));
  speed = 1;
  /** Simulated USB handshake time (ms, wall clock). */
  connectDelayMs = 700;
  phantom: PhantomConfig;
  private rng: Rng;
  private sampleEmitter = createEmitter<Sample>();
  private epoch = 0; // bumps on stop/fault to cancel in-flight waits
  private pressCount = 0;
  private fault: DeviceError | null = null;

  constructor(opts: { phantom?: PhantomConfig; seed?: number; speed?: number } = {}) {
    this.phantom = opts.phantom ?? DEFAULT_PHANTOM;
    this.rng = makeRng(opts.seed ?? this.phantom.seed);
    if (opts.speed) this.speed = opts.speed;
  }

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

  private get s() {
    return this.statusStore.getState();
  }

  /** Wait `ms` of machine time, scaled by speed; rejects if stopped or faulted meanwhile. */
  private wait(ms: number): Promise<void> {
    const epoch = this.epoch;
    const real = Number.isFinite(this.speed) ? ms / this.speed : 0;
    return new Promise((resolve, reject) => {
      const done = () => {
        if (this.fault) reject(this.fault);
        else if (epoch !== this.epoch) reject(new AbortedError());
        else resolve();
      };
      if (real < 1) queueMicrotask(done);
      else setTimeout(done, real);
    });
  }

  private ensureUsable() {
    if (this.fault) throw this.fault;
    if (this.s.link !== "connected") throw new DeviceError("NOT_CONNECTED", "Connect before moving the machine.");
  }

  async connect() {
    this.fault = null;
    this.set({ ...INITIAL_STATUS, link: "connecting", port: "Simulator" });
    await new Promise((r) => setTimeout(r, Number.isFinite(this.speed) ? this.connectDelayMs : 0));
    this.set({ link: "connected", state: "idle", firmware: SIM_FIRMWARE, error: undefined });
  }

  async disconnect() {
    this.epoch++;
    this.set({ ...INITIAL_STATUS });
  }

  async home(axes: Axis[] = ["adv", "rot", "press"]) {
    this.ensureUsable();
    this.set({ state: "homing" });
    const steps = 20;
    const from = { x: this.s.x, theta: this.s.theta };
    for (let i = 1; i <= steps; i++) {
      await this.wait(1600 / steps);
      const k = i / steps;
      this.set({
        x: axes.includes("adv") ? from.x * (1 - k) : this.s.x,
        theta: axes.includes("rot") ? from.theta * (1 - k) : this.s.theta,
        depth: axes.includes("press") ? 0 : this.s.depth,
      });
    }
    const homed = { ...this.s.homed };
    for (const a of axes) homed[a] = true;
    this.set({ state: "idle", homed, x: axes.includes("adv") ? 0 : this.s.x, theta: axes.includes("rot") ? 0 : this.s.theta });
  }

  async jog(axis: Axis, delta: number) {
    this.ensureUsable();
    if (axis === "press") {
      // Press jog: move the tip in or out; force follows the wall model once in contact.
      const depth = Math.min(6, Math.max(0, this.s.depth + delta));
      this.set({ state: "pressing" });
      await this.wait(Math.abs(delta) * 200);
      const gap = 1.3;
      const k = this.phantom.kNormal * trueRelStiffness(this.phantom, this.s.x, this.s.theta);
      this.set({ state: "idle", depth, force: depth > gap ? +forceAt(k, depth - gap).toFixed(3) : 0 });
      return;
    }
    const x = axis === "adv" ? Math.min(150, Math.max(0, this.s.x + delta)) : this.s.x;
    const theta = axis === "rot" ? Math.min(360, Math.max(0, this.s.theta + delta)) : this.s.theta;
    await this.animateMove(x, theta);
  }

  async moveTo(x: number, theta: number) {
    this.ensureUsable();
    if (!this.s.homed.adv || !this.s.homed.rot) throw new DeviceError("NOT_HOMED", "Home the advance and rotation axes first.");
    await this.animateMove(x, theta);
  }

  private async animateMove(x: number, theta: number) {
    const from = { x: this.s.x, theta: this.s.theta };
    const dur = moveDurationS(from, { x, theta }) * 1000;
    this.set({ state: "moving", depth: 0, force: 0 });
    const frames = Number.isFinite(this.speed) ? Math.max(1, Math.min(12, Math.round(dur / this.speed / 33))) : 1;
    for (let i = 1; i <= frames; i++) {
      await this.wait(dur / frames);
      const k = i / frames;
      this.set({ x: from.x + (x - from.x) * k, theta: from.theta + (theta - from.theta) * k });
    }
    this.set({ state: "idle", x, theta });
  }

  async tare() {
    this.ensureUsable();
    await this.wait(TIMING.tareS * 1000);
    this.set({ force: 0 });
  }

  async press(limits: Limits): Promise<PressRaw> {
    this.ensureUsable();
    const raw = simulatePress(this.phantom, this.s.x, this.s.theta, this.pressCount++, limits, this.rng);
    this.set({ state: "pressing" });
    // Stream samples in machine time; batch several per timer tick at high speed.
    const per = Number.isFinite(this.speed) ? Math.max(1, Math.round(this.speed / 4)) : raw.samples.length;
    for (let i = 0; i < raw.samples.length; i += per) {
      const chunk = raw.samples.slice(i, i + per);
      await this.wait((1000 / 80) * chunk.length);
      for (const smp of chunk) this.sampleEmitter.emit(smp);
      const last = chunk.at(-1)!;
      this.set({ depth: last.d, force: last.f });
    }
    await this.wait(TIMING.retractS * 1000);
    this.set({ state: "idle", depth: 0, force: 0 });
    return raw;
  }

  async stop() {
    this.epoch++;
    this.set({ state: "idle", depth: 0, force: 0, homed: { adv: false, rot: false, press: false } });
  }

  // ---- simulator-only controls (used to show error states) ----

  injectFault(kind: SimFault) {
    this.epoch++;
    if (kind === "port-lost") {
      this.fault = new DeviceError("PORT_LOST", "USB link lost. Check the cable, then reconnect.");
      this.set({ link: "error", state: "error", error: { code: this.fault.code, msg: this.fault.message } });
    } else {
      this.fault = new DeviceError("AXIS_FAULT", "Rotation axis did not reach its target. Clear the fault and rehome.");
      this.set({ state: "error", error: { code: this.fault.code, msg: this.fault.message }, homed: { ...this.s.homed, rot: false } });
    }
  }

  clearFault() {
    this.fault = null;
    const link = this.s.link === "error" ? "disconnected" : this.s.link;
    this.set({ state: "idle", error: undefined, link });
  }

  setPhantom(p: PhantomConfig) {
    this.phantom = p;
    this.rng = makeRng(p.seed);
    this.pressCount = 0;
  }
}
