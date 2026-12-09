// Synchronous ("instant") runs: tests, estimates, fixtures and replays. No timers.
import { analyzeSamples, moveDurationS, pressDurationS, simulatePress } from "./physics";
import { DEFAULT_PHANTOM } from "./phantom";
import { DEFAULT_GRID, Planner, countRaster, gridPoints } from "./planner";
import { DEFAULT_THRESHOLDS, findClusters, withRelative } from "./metrics";
import { makeRng } from "./rng";
import { wrapDeg } from "./geometry";
import type { Grid, Limits, PassKind, PhantomConfig, Press, PressRaw, Region, Run, ScanConfig, Thresholds } from "./types";

export const DEFAULT_LIMITS: Limits = { maxDepth: 4, maxForce: 4 };

export function buildPress(raw: PressRaw, id: number, t0: number, x: number, theta: number, pass: PassKind): Press {
  const a = analyzeSamples(raw.samples);
  return {
    id,
    t0: Math.round(t0),
    x,
    theta,
    pass,
    samples: raw.samples,
    contactDepth: raw.contactDepth,
    maxDepth: raw.maxDepth,
    peakForce: raw.peakForce,
    hitLimit: raw.hitLimit,
    stiffness: +a.stiffness.toFixed(4),
  };
}

export const pressDurationOf = (p: Pick<Press, "contactDepth" | "maxDepth">) => pressDurationS(p.contactDepth, p.maxDepth);

let idCounter = 0;
export const newRunId = () => `run-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export type SimulateOptions = {
  phantom?: PhantomConfig;
  seed?: number;
  name?: string;
  startedAt?: string;
  /** Stop after this many presses (for "stopped early" fixtures). */
  maxPresses?: number;
};

/** Run a whole scan instantly against the simulated phantom. */
export function simulateRun(config: ScanConfig, opts: SimulateOptions = {}): Run {
  const phantom = opts.phantom ?? DEFAULT_PHANTOM;
  const seed = opts.seed ?? phantom.seed;
  const rng = makeRng(seed);
  const planner = new Planner(config.mode, config.region, config.grid);
  let presses: Press[] = [];
  let t = 0;
  let pos = { x: 0, theta: 0 };
  for (;;) {
    if (opts.maxPresses !== undefined && presses.length >= opts.maxPresses) break;
    const pt = planner.next(planner.needsClassification ? withRelative(presses, config.thresholds) : presses);
    if (!pt) break;
    t += moveDurationS(pos, pt);
    pos = pt;
    const raw = simulatePress(phantom, pt.x, pt.theta, presses.length, config.limits, rng);
    presses.push(buildPress(raw, presses.length + 1, t * 1000, pt.x, pt.theta, pt.pass));
    t += pressDurationOf(raw);
  }
  presses = withRelative(presses, config.thresholds);
  const stopped = opts.maxPresses !== undefined && planner.planned > presses.length;
  return {
    id: newRunId(),
    name: opts.name ?? `${config.mode === "adaptive" ? "Adaptive" : "Raster"} scan`,
    startedAt: opts.startedAt ?? new Date().toISOString(),
    mode: config.mode,
    region: config.region,
    grid: config.grid,
    limits: config.limits,
    presses,
    findings: findClusters(presses, config.grid, config.groundTruth),
    duration_s: Math.round(t),
    groundTruth: config.groundTruth,
    stepLoss: { adv_mm: +rng.uniform(0, 0.05).toFixed(3), rot_deg: +rng.uniform(0, 0.2).toFixed(3) },
    source: "simulator",
    seed,
    outcome: stopped ? "stopped" : "complete",
    planned: planner.planned,
    phantom,
  };
}

const pkey = (x: number, th: number) => `${x.toFixed(2)}|${wrapDeg(th).toFixed(2)}`;

/** Re-run a stored raster scan through the adaptive planner, answering each request from the stored presses. */
export function replayAdaptive(raster: Run, thresholds: Thresholds = DEFAULT_THRESHOLDS): Run {
  const byKey = new Map(raster.presses.map((p) => [pkey(p.x, p.theta), p]));
  const planner = new Planner("adaptive", raster.region, raster.grid);
  let presses: Press[] = [];
  let t = 0;
  let pos = { x: 0, theta: 0 };
  for (;;) {
    const pt = planner.next(planner.needsClassification ? withRelative(presses, thresholds) : presses);
    if (!pt) break;
    const src =
      byKey.get(pkey(pt.x, pt.theta)) ??
      raster.presses.reduce((best, p) =>
        Math.hypot(p.x - pt.x, p.theta - pt.theta) < Math.hypot(best.x - pt.x, best.theta - pt.theta) ? p : best,
      );
    t += moveDurationS(pos, pt);
    pos = pt;
    presses.push({ ...src, id: presses.length + 1, t0: Math.round(t * 1000), x: pt.x, theta: pt.theta, pass: pt.pass, relStiffness: undefined, cls: undefined });
    t += pressDurationOf(src);
  }
  presses = withRelative(presses, thresholds);
  return {
    ...raster,
    id: newRunId(),
    name: `${raster.name} → adaptive replay`,
    mode: "adaptive",
    presses,
    findings: findClusters(presses, raster.grid, raster.groundTruth),
    duration_s: Math.round(t),
    planned: presses.length,
    outcome: "complete",
  };
}

export type Estimate = { presses: number; minutes: number; note?: string };

/** Press count and minutes for raster (exact) and adaptive (simulated on the phantom, else a typical figure). */
export function estimatePlan(
  mode: "raster" | "adaptive",
  region: Region,
  grid: Grid = DEFAULT_GRID,
  phantom?: PhantomConfig,
  limits: Limits = DEFAULT_LIMITS,
): Estimate {
  if (mode === "raster") {
    const pts = gridPoints(region, grid.fine, "raster");
    let t = 0;
    let pos = { x: 0, theta: 0 };
    for (const p of pts) {
      t += moveDurationS(pos, p) + pressDurationS(1.3, 3.6);
      pos = p;
    }
    return { presses: pts.length, minutes: t / 60 };
  }
  if (phantom) {
    const r = simulateRun({ mode, region, grid, limits, thresholds: DEFAULT_THRESHOLDS }, { phantom });
    return { presses: r.presses.length, minutes: r.duration_s / 60, note: "simulated on the current phantom" };
  }
  const coarse = gridPoints(region, grid.coarse, "coarse").length;
  const presses = Math.round(coarse + 0.08 * countRaster(region, grid));
  return { presses, minutes: (presses * 2) / 60, note: "typical; depends on what the coarse pass finds" };
}

export { DEFAULT_GRID };
