// ScanController: runs a plan against any DataSource and exposes live state as a zustand vanilla store.
import { createStore } from "zustand/vanilla";
import { findClusters, withRelative } from "./metrics";
import { moveDurationS } from "./physics";
import { Planner, countRaster, type PlanPoint } from "./planner";
import { buildPress, newRunId, pressDurationOf } from "./simrun";
import type { DataSource } from "./datasource/types";
import type { Finding, PhantomConfig, Press, Run, Sample, ScanConfig, ScanPhase } from "./types";

export type RecentCurve = { id: number; samples: Sample[]; contactDepth: number; cls?: Press["cls"] };

export type ScanState = {
  phase: ScanPhase;
  /** Phase to return to on resume. */
  resumePhase: ScanPhase | null;
  config: ScanConfig | null;
  presses: Press[];
  findings: Finding[];
  planned: number;
  rasterEquivalent: number;
  current: { x: number; theta: number; pass: Press["pass"] } | null;
  live: Sample[];
  recent: RecentCurve[];
  elapsed_s: number;
  eta_s: number;
  pending: PlanPoint[];
  flagged: { x: number; theta: number }[];
  error: { code: string; msg: string } | null;
  run: Run | null;
  /** Set when the state is a replay of a stored run. */
  replayOf: string | null;
  startedAt: string | null;
};

export const IDLE_SCAN: ScanState = {
  phase: "idle",
  resumePhase: null,
  config: null,
  presses: [],
  findings: [],
  planned: 0,
  rasterEquivalent: 0,
  current: null,
  live: [],
  recent: [],
  elapsed_s: 0,
  eta_s: 0,
  pending: [],
  flagged: [],
  error: null,
  run: null,
  replayOf: null,
  startedAt: null,
};

const RECENT_N = 5;
const AVG_PRESS_S = 1.9;

export type StartOptions = {
  /** Run the first N presses instantly (used for demo states and screenshots). */
  fastForward?: number;
  /** Pause right after fast-forwarding. */
  pauseAfterFastForward?: boolean;
  phantom?: PhantomConfig;
};

export class ScanController {
  readonly store = createStore<ScanState>(() => ({ ...IDLE_SCAN }));
  private source: DataSource;
  private token = 0;
  private pauseGate: { promise: Promise<void>; release: () => void } | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private liveBuf: Sample[] = [];
  private unsubSamples: (() => void) | null = null;

  constructor(source: DataSource) {
    this.source = source;
  }

  setSource(source: DataSource) {
    this.source = source;
  }

  get state() {
    return this.store.getState();
  }

  private set(p: Partial<ScanState>) {
    this.store.setState(p);
  }

  /** Batch sample updates to ~20 Hz so React isn't flooded at high playback speeds. */
  private pushSample = (s: Sample) => {
    this.liveBuf.push(s);
    if (!this.flushTimer)
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.set({ live: [...this.liveBuf] });
      }, 50);
  };

  private beginPress() {
    this.liveBuf = [];
    this.set({ live: [] });
  }

  reset() {
    this.token++;
    this.pauseGate?.release();
    this.pauseGate = null;
    this.unsubSamples?.();
    this.unsubSamples = null;
    this.set({ ...IDLE_SCAN });
  }

  async start(config: ScanConfig, opts: StartOptions = {}) {
    this.reset();
    const token = this.token;
    const planner = new Planner(config.mode, config.region, config.grid);
    const startedAt = new Date().toISOString();
    this.set({
      config,
      phase: planner.phase === "raster" ? "raster" : "coarse",
      planned: planner.planned,
      rasterEquivalent: countRaster(config.region, config.grid),
      pending: [...planner.remaining],
      startedAt,
    });
    this.unsubSamples = this.source.samples().subscribe(this.pushSample);
    const userSpeed = this.source.speed;
    if (opts.fastForward) this.source.speed = Infinity;
    let presses: Press[] = [];
    let t = 0;
    let pos = { x: this.source.statusStore.getState().x, theta: this.source.statusStore.getState().theta };
    try {
      for (;;) {
        if (token !== this.token) return;
        if (opts.fastForward && presses.length >= opts.fastForward && !Number.isFinite(this.source.speed)) {
          this.source.speed = userSpeed;
          this.flushNow();
          if (opts.pauseAfterFastForward) this.pause();
        }
        if (this.pauseGate) await this.pauseGate.promise;
        if (token !== this.token) return;
        const pt = planner.next(planner.needsClassification ? withRelative(presses, config.thresholds) : presses);
        const phase = planner.phase === "done" ? "complete" : planner.phase;
        this.set({ flagged: planner.flagged, planned: planner.planned, pending: [...planner.remaining] });
        if (this.state.phase !== "paused") this.set({ phase: phase as ScanPhase });
        else this.set({ resumePhase: phase as ScanPhase });
        if (!pt) break;
        this.set({ current: pt });
        await this.source.moveTo(pt.x, pt.theta);
        t += moveDurationS(pos, pt);
        pos = pt;
        await this.source.tare();
        this.beginPress();
        const raw = await this.source.press(config.limits);
        if (token !== this.token) return;
        const press = buildPress(raw, presses.length + 1, t * 1000, pt.x, pt.theta, pt.pass);
        t += pressDurationOf(raw);
        presses = withRelative([...presses, press], config.thresholds);
        const last = presses.at(-1)!;
        const remaining = planner.remaining.length;
        this.set({
          presses,
          findings: findClusters(presses, config.grid, config.groundTruth),
          recent: [...this.state.recent, { id: last.id, samples: raw.samples, contactDepth: raw.contactDepth, cls: last.cls }].slice(-RECENT_N),
          elapsed_s: t,
          eta_s: remaining * (presses.length ? t / presses.length : AVG_PRESS_S),
        });
      }
      this.source.speed = userSpeed;
      this.flushNow();
      this.finish("complete", presses, t, opts.phantom);
    } catch (e) {
      this.source.speed = userSpeed;
      if (token !== this.token) return;
      const aborted = e instanceof Error && e.name === "AbortedError";
      if (aborted) this.finish("stopped", presses, t, opts.phantom);
      else {
        const err = e as { code?: string; message?: string };
        this.set({ error: { code: err.code ?? "ERROR", msg: err.message ?? String(e) } });
        this.finish("error", presses, t, opts.phantom);
      }
    } finally {
      this.unsubSamples?.();
      this.unsubSamples = null;
    }
  }

  private flushNow() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.set({ live: [...this.liveBuf] });
  }

  private finish(outcome: "complete" | "stopped" | "error", presses: Press[], t: number, phantom?: PhantomConfig) {
    const c = this.state.config!;
    const run: Run = {
      id: newRunId(),
      name: c.name ?? `${c.mode === "adaptive" ? "Adaptive" : "Raster"} scan`,
      startedAt: this.state.startedAt ?? new Date().toISOString(),
      mode: c.mode,
      region: c.region,
      grid: c.grid,
      limits: c.limits,
      presses,
      findings: findClusters(presses, c.grid, c.groundTruth),
      duration_s: Math.round(t),
      groundTruth: c.groundTruth,
      stepLoss: this.source.kind === "simulator" ? { adv_mm: +(Math.random() * 0.05).toFixed(3), rot_deg: +(Math.random() * 0.2).toFixed(3) } : undefined,
      source: this.source.kind,
      outcome,
      planned: this.state.planned,
      phantom,
    };
    this.set({ phase: outcome, run, current: outcome === "complete" ? null : this.state.current, eta_s: 0, pending: outcome === "complete" ? [] : this.state.pending });
  }

  pause() {
    const ph = this.state.phase;
    if (!["coarse", "refining", "raster"].includes(ph)) return;
    let release!: () => void;
    const promise = new Promise<void>((r) => (release = r));
    this.pauseGate = { promise, release };
    this.set({ phase: "paused", resumePhase: ph });
  }

  resume() {
    if (this.state.phase !== "paused") return;
    const gate = this.pauseGate;
    this.pauseGate = null;
    this.set({ phase: this.state.resumePhase ?? "coarse", resumePhase: null });
    gate?.release();
  }

  async stop() {
    const wasPaused = this.state.phase === "paused";
    await this.source.stop();
    if (wasPaused) {
      // The loop is parked on the pause gate: end it here.
      this.token++;
      this.pauseGate?.release();
      this.pauseGate = null;
      this.finish("stopped", this.state.presses, this.state.elapsed_s);
    }
  }

  /** Play back a stored run press by press (no machine), at `speed`× real time. */
  async replay(run: Run, speed = 10) {
    this.reset();
    const token = this.token;
    const config: ScanConfig = {
      mode: run.mode === "raster" ? "raster" : "adaptive",
      region: run.region,
      grid: run.grid,
      limits: run.limits,
      thresholds: { stiffer: 1.5, softer: 0.7 },
      name: run.name,
      groundTruth: run.groundTruth,
    };
    this.set({ config, replayOf: run.id, planned: run.presses.length, rasterEquivalent: countRaster(run.region, run.grid), startedAt: run.startedAt });
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / Math.max(1, this.replaySpeed)));
    this.replaySpeed = speed;
    const shown: Press[] = [];
    for (const p of run.presses) {
      if (token !== this.token) return;
      if (this.pauseGate) await this.pauseGate.promise;
      if (token !== this.token) return;
      const phase: ScanPhase = p.pass === "coarse" ? "coarse" : p.pass === "fine" ? "refining" : "raster";
      if (this.state.phase !== "paused") this.set({ phase });
      this.set({ current: { x: p.x, theta: p.theta, pass: p.pass }, pending: run.presses.slice(shown.length + 1) });
      this.beginPress();
      const per = Math.max(1, Math.round(this.replaySpeed / 4));
      for (let i = 0; i < p.samples.length; i += per) {
        await sleep(12.5 * per);
        p.samples.slice(i, i + per).forEach((s) => this.liveBuf.push(s));
        this.set({ live: [...this.liveBuf] });
      }
      shown.push(p);
      const presses = withRelative(shown, config.thresholds);
      this.set({
        presses,
        findings: findClusters(presses, run.grid, run.groundTruth),
        recent: [...this.state.recent, { id: p.id, samples: p.samples, contactDepth: p.contactDepth, cls: presses.at(-1)!.cls }].slice(-RECENT_N),
        elapsed_s: (p.t0 + pressDurationOf(p) * 1000) / 1000,
        eta_s: Math.max(0, run.duration_s - p.t0 / 1000),
      });
      await sleep(400);
    }
    if (token === this.token) this.set({ phase: "complete", run, current: null, pending: [] });
  }

  replaySpeed = 10;
}
