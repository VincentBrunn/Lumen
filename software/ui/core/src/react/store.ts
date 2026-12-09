// One app store per concept: data source, device status, scan, setup, settings, saved runs.
// Concepts read state with useApp(selector) and call actions; they never touch a source directly.
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { get as idbGet, set as idbSet } from "idb-keyval";
import { SimulatorSource, type SimFault } from "../datasource/simulator";
import { BleSource } from "../datasource/ble";
import { DEFAULT_RING, ringGrid, ringLimits, ringRegion, type RingSetup } from "../ring";
export * from "../ring";
import { INITIAL_STATUS, type DataSource } from "../datasource/types";
import { ScanController, IDLE_SCAN, type ScanState } from "../scan";
import { DEFAULT_PHANTOM } from "../phantom";
import { DEFAULT_GRID, DEMO_REGION, FULL_REGION } from "../planner";
import { DEFAULT_THRESHOLDS, calibStats, compareRuns, findClusters, withRelative, type CalibStats, type Comparison } from "../metrics";
import { DEFAULT_LIMITS, buildPress, replayAdaptive, simulateRun, estimatePlan, type Estimate } from "../simrun";
import { generateTrials } from "../fixtures";
import type { ColormapId } from "../colormap";
import type { Axis, DeviceStatus, Grid, GroundTruth, Limits, PhantomConfig, Press, Region, Run, Sample, Thresholds } from "../types";

export type Settings = {
  theme: string;
  colormap: ColormapId;
  /** Show the wall angle as degrees or as arc length in mm. */
  thetaUnits: "deg" | "mm";
  reduceMotion: boolean;
  sound: boolean;
  showPockets: boolean;
  grid: Grid;
  limits: Limits;
  thresholds: Thresholds;
  simSeed: number;
  /** Multiplier on simulator noise (1 = data-model defaults). */
  simNoise: number;
  simContents: GroundTruth;
  playbackSpeed: number;
  /** Generate simulated trials so Trials and Results have data. */
  demoTrials: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  theme: "default",
  colormap: "PuOr",
  thetaUnits: "deg",
  reduceMotion: false,
  sound: false,
  showPockets: false,
  grid: DEFAULT_GRID,
  limits: DEFAULT_LIMITS,
  thresholds: DEFAULT_THRESHOLDS,
  simSeed: DEFAULT_PHANTOM.seed,
  simNoise: 1,
  simContents: DEFAULT_PHANTOM.contents,
  playbackSpeed: 1,
  demoTrials: true,
};

export type RegionPreset = "demo" | "full" | "custom" | "ring";

/** Region, mode, grid and limits the scan will actually use (the test ring overrides all four). */
export function effectivePlan(setup: Setup, settings: Settings) {
  if (setup.preset === "ring") {
    const r = setup.ring ?? DEFAULT_RING;
    return { region: ringRegion(r), mode: "raster" as const, grid: ringGrid(r), limits: ringLimits(r) };
  }
  return { region: setup.region, mode: setup.mode, grid: settings.grid, limits: settings.limits };
}

export type Setup = {
  preset: RegionPreset;
  region: Region;
  mode: "adaptive" | "raster";
  name: string;
  ring?: RingSetup;
  groundTruth: GroundTruth | null;
};

export type UiState = {
  setupAdvanced: boolean;
  trialsTab: "runs" | "detection" | "calibration" | "steploss";
  resultsTab: "map" | "compare";
  liveView: "2d" | "3d";
};

export type TestPress = { samples: Sample[]; contactDepth: number; stiffness?: number; peakForce?: number; hitLimit?: string; running: boolean };

export type Calib = { running: boolean; n: number; at: { x: number; theta: number }; presses: Press[]; stats: CalibStats | null };

type Busy = null | "connecting" | "homing" | "jogging" | "tare" | "test-press" | "calibrating" | "extending";

export type AppState = {
  sourceKind: "simulator" | "device";
  status: DeviceStatus;
  busy: Busy;
  lastError: string | null;
  testPress: TestPress | null;
  scan: ScanState;
  setup: Setup;
  settings: Settings;
  ui: UiState;
  runs: Run[];
  savedIds: string[];
  /** Run shown on Results (falls back to the last scan, then the first trial). */
  resultRunId: string | null;
  selectedPressId: number | null;
  calib: Calib;

  // actions
  setSourceKind(kind: "simulator" | "device"): void;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  home(): Promise<void>;
  /** Home some axes only (Demo screen). */
  homeAxes(axes: Axis[]): Promise<void>;
  /** Move to an absolute position (Demo screen). */
  goTo(x: number, theta: number): Promise<void>;
  /** Tip out and hold / tip back to the start (Demo screen). */
  extend(): Promise<void>;
  retract(): Promise<void>;
  jog(axis: Axis, delta: number): Promise<void>;
  tare(): Promise<void>;
  runTestPress(): Promise<void>;
  stopAll(): Promise<void>;
  injectFault(kind: SimFault): void;
  clearFault(): void;

  setSetup(p: Partial<Setup>): void;
  setPreset(p: RegionPreset): void;
  startScan(opts?: { fastForward?: number; pauseAfterFastForward?: boolean }): Promise<void>;
  pause(): void;
  resume(): void;
  stopScan(): Promise<void>;
  resetScan(): void;
  replayRun(id: string): void;
  setPlaybackSpeed(v: number): void;

  saveRun(name?: string): Promise<Run | null>;
  deleteRun(id: string): Promise<void>;
  setGroundTruthForRun(id: string, gt: GroundTruth): void;
  selectResultRun(id: string | null): void;
  selectPress(id: number | null): void;

  runCalibration(n?: number): Promise<void>;

  setSettings(p: Partial<Settings>): void;
  setUi(p: Partial<UiState>): void;
  clearLocalData(): Promise<void>;
};

// ---- sources and controller live outside React ----
const sim = new SimulatorSource({ phantom: DEFAULT_PHANTOM });
let device: BleSource | null = null;
/** The Bluetooth source, once the device data source has been chosen. */
export const getDevice = () => device;
let active: DataSource = sim;
const controller = new ScanController(active);
let unsubStatus: (() => void) | null = null;

export const getSimulator = () => sim;
export const getController = () => controller;

const IDB_KEY = "pm.savedRuns.v1";

/** Per-concept defaults (set by initConceptDefaults); clearLocalData returns to these. */
export let conceptDefaults: Partial<Settings> = {};
export const setConceptDefaults = (d: Partial<Settings>) => {
  conceptDefaults = d;
};

function phantomFrom(s: Settings): PhantomConfig {
  return {
    ...DEFAULT_PHANTOM,
    seed: s.simSeed,
    contents: s.simContents,
    noise: DEFAULT_PHANTOM.noise * s.simNoise,
    spread: DEFAULT_PHANTOM.spread * s.simNoise,
    forceNoise: DEFAULT_PHANTOM.forceNoise * s.simNoise,
  };
}

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.05;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.15);
  } catch {
    /* audio unavailable */
  }
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => {
      const bindSource = (src: DataSource) => {
        unsubStatus?.();
        active = src;
        controller.setSource(src);
        set({ status: src.statusStore.getState() });
        unsubStatus = src.statusStore.subscribe((status) => set({ status }));
      };
      const guard = async (busy: Busy, fn: () => Promise<void>) => {
        set({ busy, lastError: null });
        try {
          await fn();
        } catch (e) {
          const err = e as Error;
          if (err.name !== "AbortedError") set({ lastError: err.message });
        } finally {
          set({ busy: null });
        }
      };
      queueMicrotask(() => bindSource(sim));
      controller.store.subscribe((scan, prev) => {
        set({ scan });
        if (scan.phase === "complete" && prev.phase !== "complete" && get().settings.sound) beep();
      });

      return {
        sourceKind: "simulator",
        status: { ...INITIAL_STATUS },
        busy: null,
        lastError: null,
        testPress: null,
        scan: { ...IDLE_SCAN },
        setup: { preset: "demo", region: DEMO_REGION, mode: "adaptive", name: "", groundTruth: null },
        settings: DEFAULT_SETTINGS,
        ui: { setupAdvanced: false, trialsTab: "runs", resultsTab: "map", liveView: "2d" },
        runs: [],
        savedIds: [],
        resultRunId: null,
        selectedPressId: null,
        calib: { running: false, n: 20, at: { x: 30, theta: 90 }, presses: [], stats: null },

        setSourceKind(kind) {
          if (get().sourceKind === kind) return;
          void active.disconnect();
          if (kind === "device") device ??= new BleSource();
          bindSource(kind === "device" ? device! : sim);
          set({ sourceKind: kind });
        },
        async connect() {
          if (active === sim) sim.setPhantom(phantomFrom(get().settings));
          await guard("connecting", () => active.connect());
        },
        async disconnect() {
          controller.reset();
          await active.disconnect();
        },
        home: () => guard("homing", () => active.home()),
        homeAxes: (axes) => guard("homing", () => active.home(axes)),
        goTo: (x, theta) => guard("jogging", () => (active instanceof BleSource ? active.moveToNearest(x, theta) : active.moveTo(x, theta))),
        extend: () => guard("extending", () => (active instanceof BleSource ? active.extend() : active.jog("press", 4 - get().status.depth))),
        retract: () => guard("extending", () => (active instanceof BleSource ? active.retract() : active.jog("press", -get().status.depth))),
        jog: (axis, delta) => guard("jogging", () => active.jog(axis, delta)),
        tare: () => guard("tare", () => active.tare()),
        async runTestPress() {
          const samples: Sample[] = [];
          set({ testPress: { samples, contactDepth: 0, running: true } });
          const unsub = active.samples().subscribe((s) => {
            samples.push(s);
            set({ testPress: { samples: [...samples], contactDepth: 0, running: true } });
          });
          await guard("test-press", async () => {
            await active.tare();
            const raw = await active.press(effectivePlan(get().setup, get().settings).limits);
            const p = buildPress(raw, 0, 0, get().status.x, get().status.theta, "calib");
            set({ testPress: { samples: raw.samples, contactDepth: raw.contactDepth, stiffness: p.stiffness, peakForce: raw.peakForce, hitLimit: raw.hitLimit, running: false } });
          });
          unsub();
          const tp = get().testPress;
          if (tp?.running) set({ testPress: { ...tp, running: false } });
        },
        async stopAll() {
          if (["coarse", "refining", "raster", "paused"].includes(controller.state.phase)) await controller.stop();
          else await active.stop();
        },
        injectFault(kind) {
          if (active === sim) sim.injectFault(kind);
        },
        clearFault() {
          if (active === sim) sim.clearFault();
          set({ lastError: null });
        },

        setSetup(p) {
          const setup = { ...get().setup, ...p };
          if (setup.preset === "ring") setup.region = ringRegion(setup.ring ?? DEFAULT_RING);
          set({ setup });
        },
        setPreset(preset) {
          const ring = get().setup.ring ?? DEFAULT_RING;
          const region = preset === "demo" ? DEMO_REGION : preset === "full" ? FULL_REGION : preset === "ring" ? ringRegion(ring) : get().setup.region;
          set({ setup: { ...get().setup, preset, region } });
        },
        async startScan(opts = {}) {
          const { setup, settings } = get();
          set({ selectedPressId: null, resultRunId: null });
          active.speed = settings.playbackSpeed;
          const plan = effectivePlan(setup, settings);
          if (setup.preset === "ring" && active instanceof BleSource) {
            const r = setup.ring ?? DEFAULT_RING;
            try {
              await active.setSpeeds({ adv: r.advSpeed, rot: r.rotSpeed, servo: r.servoUs });
            } catch (e) {
              set({ lastError: (e as Error).message });
              return;
            }
          }
          await controller.start(
            {
              mode: plan.mode,
              region: plan.region,
              grid: plan.grid,
              limits: plan.limits,
              thresholds: settings.thresholds,
              name: setup.name || (setup.preset === "ring" ? "Test ring" : undefined),
              groundTruth: setup.groundTruth ?? undefined,
            },
            { ...opts, phantom: active === sim ? sim.phantom : undefined },
          );
        },
        pause: () => controller.pause(),
        resume: () => controller.resume(),
        stopScan: () => controller.stop(),
        resetScan: () => controller.reset(),
        replayRun(id) {
          const run = get().runs.find((r) => r.id === id);
          if (run) void controller.replay(run, Math.max(5, get().settings.playbackSpeed));
        },
        setPlaybackSpeed(v) {
          active.speed = v;
          controller.replaySpeed = v;
          set({ settings: { ...get().settings, playbackSpeed: v } });
        },

        async saveRun(name) {
          const run = get().scan.run;
          if (!run) return null;
          const named = { ...run, name: name || run.name };
          const savedIds = [...get().savedIds, named.id];
          const runs = [named, ...get().runs.filter((r) => r.id !== named.id)];
          set({ runs, savedIds, resultRunId: named.id });
          await idbSet(IDB_KEY, runs.filter((r) => savedIds.includes(r.id)));
          return named;
        },
        async deleteRun(id) {
          const savedIds = get().savedIds.filter((x) => x !== id);
          const runs = get().runs.filter((r) => r.id !== id);
          set({ runs, savedIds, resultRunId: get().resultRunId === id ? null : get().resultRunId });
          await idbSet(IDB_KEY, runs.filter((r) => savedIds.includes(r.id)));
        },
        setGroundTruthForRun(id, gt) {
          const apply = (r: Run) => ({ ...r, groundTruth: gt, findings: findClusters(r.presses, r.grid, gt) });
          const scanRun = get().scan.run;
          set({
            runs: get().runs.map((r) => (r.id === id ? apply(r) : r)),
            ...(scanRun?.id === id ? { scan: { ...get().scan, run: apply(scanRun) } } : {}),
          });
        },
        selectResultRun: (id) => set({ resultRunId: id, selectedPressId: null }),
        selectPress: (id) => set({ selectedPressId: id }),

        async runCalibration(n = get().calib.n) {
          const at = { x: get().status.x, theta: get().status.theta };
          set({ calib: { running: true, n, at, presses: [], stats: null } });
          await guard("calibrating", async () => {
            let presses: Press[] = [];
            for (let i = 0; i < n; i++) {
              await active.tare();
              const raw = await active.press(get().settings.limits);
              presses = withRelative([...presses, buildPress(raw, i + 1, 0, at.x, at.theta, "calib")]);
              set({ calib: { running: true, n, at, presses, stats: calibStats(presses) } });
            }
          });
          set({ calib: { ...get().calib, running: false } });
        },

        setSettings(p) {
          const settings = { ...get().settings, ...p };
          set({ settings });
          if (p.simSeed !== undefined || p.simNoise !== undefined || p.simContents) sim.setPhantom(phantomFrom(settings));
          if (p.demoTrials !== undefined) void loadRuns(settings.demoTrials);
        },
        setUi: (p) => set({ ui: { ...get().ui, ...p } }),
        async clearLocalData() {
          await idbSet(IDB_KEY, []);
          localStorage.removeItem("pm.app.v1");
          set({ settings: { ...DEFAULT_SETTINGS, ...conceptDefaults }, savedIds: [], runs: get().settings.demoTrials ? fixtureRuns() : [] });
        },
      };
    },
    {
      name: "pm.app.v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ settings: s.settings, setup: s.setup }),
      version: 1,
    },
  ),
);

let fixtures: Run[] | null = null;
const fixtureRuns = () => (fixtures ??= generateTrials());

async function loadRuns(withFixtures: boolean) {
  let saved: Run[] = [];
  try {
    saved = ((await idbGet(IDB_KEY)) as Run[] | undefined) ?? [];
  } catch {
    /* IndexedDB unavailable (private mode): saved runs live in memory only */
  }
  useApp.setState({ runs: [...saved, ...(withFixtures ? fixtureRuns() : [])], savedIds: saved.map((r) => r.id) });
}

void loadRuns(useApp.getState().settings.demoTrials);

// ---- derived selectors ----

export const SCANNING_PHASES = ["coarse", "refining", "raster"] as const;

/** True while anything moves (drives the always-visible Stop). */
export const selectMoving = (s: AppState) =>
  ["moving", "pressing", "homing"].includes(s.status.state) || (SCANNING_PHASES as readonly string[]).includes(s.scan.phase) || s.scan.phase === "paused" || s.busy === "calibrating";

/** The run Results shows. */
export function selectResultRun(s: AppState): Run | null {
  if (s.resultRunId) return s.runs.find((r) => r.id === s.resultRunId) ?? (s.scan.run?.id === s.resultRunId ? s.scan.run : null);
  if (s.scan.run && s.scan.run.presses.length) return s.scan.run;
  return s.runs.find((r) => r.mode === "adaptive" && r.outcome === "complete") ?? null;
}

const compareCache = new WeakMap<Run, { label: string; adaptive: Run; raster: Run; cmp: Comparison } | null>();

/**
 * Adaptive vs raster for a run. Raster run → replay it through the adaptive planner.
 * Adaptive simulator run → simulate a raster on the same phantom. Device adaptive → null.
 */
export function comparisonFor(run: Run | null) {
  if (!run || run.mode === "calib") return null;
  if (compareCache.has(run)) return compareCache.get(run)!;
  let out: { label: string; adaptive: Run; raster: Run; cmp: Comparison } | null = null;
  if (run.mode === "raster") {
    const adaptive = replayAdaptive(run);
    out = { label: "This raster run replayed through the adaptive planner", adaptive, raster: run, cmp: compareRuns(adaptive, run) };
  } else if (run.phantom) {
    const raster = simulateRun(
      { mode: "raster", region: run.region, grid: run.grid, limits: run.limits, thresholds: DEFAULT_THRESHOLDS, groundTruth: run.groundTruth },
      { phantom: run.phantom, seed: run.seed },
    );
    out = { label: "Raster simulated on the same phantom", adaptive: run, raster, cmp: compareRuns(run, raster) };
  }
  compareCache.set(run, out);
  return out;
}

/** Estimates for both modes for the current setup (memoised on region + grid). */
const estCache = new Map<string, { raster: Estimate; adaptive: Estimate }>();
export function estimatesFor(region: Region, grid: Grid, sourceKind: "simulator" | "device", limits: Limits = DEFAULT_LIMITS) {
  const k = JSON.stringify([region, grid, sourceKind, limits, sourceKind === "simulator" ? sim.phantom : null]);
  if (!estCache.has(k))
    estCache.set(k, {
      raster: estimatePlan("raster", region, grid, undefined, limits),
      adaptive: estimatePlan("adaptive", region, grid, sourceKind === "simulator" ? sim.phantom : undefined, limits),
    });
  return estCache.get(k)!;
}

export { FULL_REGION, DEMO_REGION };
