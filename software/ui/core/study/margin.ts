// Task 02b B2: the adaptive planner and instant-run loop with the refine margin as a parameter.
//
// Core hard-codes a one-fine-cell margin in `refinePoints`, and `simulateRun` builds its own
// `Planner`, so neither can be given another margin without editing core (not allowed in this
// run). These are line-for-line copies of `refinePoints`, `Planner` and `simulateRun` with one
// change: the margin `m` (in fine cells) replaces the fixed 1. `study-harness.test.ts` checks
// that m = 1 gives exactly core's plan and core's run, press for press.
import { angleDiff, wrapDeg } from "../src/geometry";
import { DEFAULT_PHANTOM } from "../src/phantom";
import { moveDurationS, simulatePress } from "../src/physics";
import { gridPoints, sortPoints, type PlanPoint } from "../src/planner";
import { findClusters, withRelative } from "../src/metrics";
import { makeRng } from "../src/rng";
import { buildPress, pressDurationOf, type SimulateOptions } from "../src/simrun";
import type { Grid, Press, Region, Run, ScanConfig } from "../src/types";

/** Same rounding as the core planner's private de-duplication key. */
const key = (x: number, th: number) => `${x.toFixed(2)}|${wrapDeg(th).toFixed(2)}`;

/** Core `refinePoints` with the margin `m` (fine cells) as a parameter; m = 1 is core's. */
export function refinePointsMargin(
  region: Region,
  grid: Grid,
  flagged: { x: number; theta: number }[],
  done: Press[],
  m: number,
): PlanPoint[] {
  const have = new Set(done.map((p) => key(p.x, p.theta)));
  const fine = gridPoints(region, grid.fine, "fine");
  const hx = grid.coarse.dx / 2 + m * grid.fine.dx + 1e-6;
  const hth = grid.coarse.dth / 2 + m * grid.fine.dth + 1e-6;
  const out: PlanPoint[] = [];
  for (const pt of fine) {
    if (have.has(key(pt.x, pt.theta))) continue;
    if (flagged.some((c) => Math.abs(pt.x - c.x) <= hx && Math.abs(angleDiff(c.theta, pt.theta)) <= hth)) out.push(pt);
  }
  return sortPoints(out);
}

/** Core `Planner` in adaptive mode, refining with margin `m`. */
export class MarginPlanner {
  private queue: PlanPoint[];
  private refined = false;
  private issued = 0;
  flagged: { x: number; theta: number }[] = [];

  constructor(
    readonly region: Region,
    readonly grid: Grid,
    readonly margin: number,
  ) {
    this.queue = gridPoints(region, grid.coarse, "coarse");
  }

  get planned(): number {
    return this.issued + this.queue.length;
  }

  get needsClassification(): boolean {
    return this.queue.length === 0 && !this.refined;
  }

  next(presses: Press[]): PlanPoint | null {
    if (this.queue.length === 0 && !this.refined) {
      this.refined = true;
      this.flagged = presses.filter((p) => p.pass === "coarse" && p.cls && p.cls !== "normal").map((p) => ({ x: p.x, theta: p.theta }));
      this.queue = refinePointsMargin(this.region, this.grid, this.flagged, presses, this.margin);
    }
    const pt = this.queue.shift() ?? null;
    if (pt) this.issued++;
    return pt;
  }
}

export type MarginRun = Omit<Run, "id"> & { flagged: number };

/**
 * Core `simulateRun` for an adaptive scan with refine margin `m`. No `id` (it reads the wall
 * clock); `startedAt` must be passed. Returns the number of flagged coarse cells as well.
 */
export function simulateAdaptiveMargin(
  config: ScanConfig,
  opts: Required<Pick<SimulateOptions, "startedAt">> & Omit<SimulateOptions, "maxPresses">,
  m: number,
): MarginRun {
  if (config.mode !== "adaptive") throw new Error("simulateAdaptiveMargin is for adaptive scans");
  const phantom = opts.phantom ?? DEFAULT_PHANTOM;
  const seed = opts.seed ?? phantom.seed;
  const rng = makeRng(seed);
  const planner = new MarginPlanner(config.region, config.grid, m);
  let presses: Press[] = [];
  let t = 0;
  let pos = { x: 0, theta: 0 };
  for (;;) {
    const pt = planner.next(planner.needsClassification ? withRelative(presses, config.thresholds) : presses);
    if (!pt) break;
    t += moveDurationS(pos, pt);
    pos = pt;
    const raw = simulatePress(phantom, pt.x, pt.theta, presses.length, config.limits, rng);
    presses.push(buildPress(raw, presses.length + 1, t * 1000, pt.x, pt.theta, pt.pass));
    t += pressDurationOf(raw);
  }
  presses = withRelative(presses, config.thresholds);
  return {
    name: opts.name ?? "Adaptive scan",
    startedAt: opts.startedAt,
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
    outcome: "complete",
    planned: planner.planned,
    phantom,
    flagged: planner.flagged.length,
  };
}
