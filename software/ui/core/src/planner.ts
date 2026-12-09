// Scan planners. The browser plans; the device only executes moves and presses.
import { angleDiff, isFullTurn, lattice, wrapDeg } from "./geometry";
import type { Grid, GridStep, PassKind, Press, Region, ScanMode } from "./types";

export type PlanPoint = { x: number; theta: number; pass: PassKind };
export type PlannerPhase = "coarse" | "refining" | "raster" | "done";

export const DEFAULT_GRID: Grid = { coarse: { dx: 10, dth: 15 }, fine: { dx: 5, dth: 5 } };
export const FULL_REGION: Region = { x0: 0, x1: 150, th0: 0, th1: 360 };
/** Default demo sector: 90° × 60 mm over pockets 1–3 (hard, soft, normal by default). */
export const DEMO_REGION: Region = { x0: 25, x1: 85, th0: 210, th1: 300 };

const key = (x: number, th: number) => `${x.toFixed(2)}|${wrapDeg(th).toFixed(2)}`;

/** Lattice points over a region for one grid step, sorted by x then theta (one approach direction). */
export function gridPoints(region: Region, step: GridStep, pass: PassKind): PlanPoint[] {
  const xs = lattice(region.x0, region.x1, step.dx);
  const ths = lattice(region.th0, region.th1, step.dth, isFullTurn(region));
  const pts: PlanPoint[] = [];
  for (const x of xs) for (const th of ths) pts.push({ x, theta: wrapDeg(th), pass });
  return pts;
}

export function sortPoints(pts: PlanPoint[]): PlanPoint[] {
  return pts.toSorted((a, b) => a.x - b.x || a.theta - b.theta);
}

/** Fine points around flagged coarse cells, with a one-fine-cell margin, minus points already pressed. */
export function refinePoints(region: Region, grid: Grid, flagged: { x: number; theta: number }[], done: Press[]): PlanPoint[] {
  const have = new Set(done.map((p) => key(p.x, p.theta)));
  const fine = gridPoints(region, grid.fine, "fine");
  const hx = grid.coarse.dx / 2 + grid.fine.dx + 1e-6;
  const hth = grid.coarse.dth / 2 + grid.fine.dth + 1e-6;
  const out: PlanPoint[] = [];
  for (const pt of fine) {
    if (have.has(key(pt.x, pt.theta))) continue;
    if (flagged.some((c) => Math.abs(pt.x - c.x) <= hx && Math.abs(angleDiff(c.theta, pt.theta)) <= hth)) out.push(pt);
  }
  return sortPoints(out);
}

/**
 * Stateful planner. Call `next(presses)` with every press so far (classified),
 * and it returns the next point or null when the scan is complete.
 */
export class Planner {
  readonly mode: Exclude<ScanMode, "calib">;
  readonly region: Region;
  readonly grid: Grid;
  private queue: PlanPoint[];
  private refined = false;
  private _phase: PlannerPhase;
  private issued = 0;
  /** Coarse cells that triggered refinement (for overlays). */
  flagged: { x: number; theta: number }[] = [];

  constructor(mode: Exclude<ScanMode, "calib">, region: Region, grid: Grid = DEFAULT_GRID) {
    this.mode = mode;
    this.region = region;
    this.grid = grid;
    if (mode === "raster") {
      this.queue = gridPoints(region, grid.fine, "raster");
      this._phase = "raster";
    } else {
      this.queue = gridPoints(region, grid.coarse, "coarse");
      this._phase = "coarse";
    }
  }

  get phase(): PlannerPhase {
    return this._phase;
  }

  /** Total presses planned so far (issued + queued). Grows when refinement starts. */
  get planned(): number {
    return this.issued + this.queue.length;
  }

  get remaining(): readonly PlanPoint[] {
    return this.queue;
  }

  /** True when the next call to `next` will decide refinement and so needs classified presses. */
  get needsClassification(): boolean {
    return this.queue.length === 0 && this.mode === "adaptive" && !this.refined;
  }

  next(presses: Press[]): PlanPoint | null {
    if (this.queue.length === 0 && this.mode === "adaptive" && !this.refined) {
      this.refined = true;
      this.flagged = presses.filter((p) => p.pass === "coarse" && p.cls && p.cls !== "normal").map((p) => ({ x: p.x, theta: p.theta }));
      this.queue = refinePoints(this.region, this.grid, this.flagged, presses);
      this._phase = this.queue.length ? "refining" : "done";
    }
    const pt = this.queue.shift() ?? null;
    if (pt) this.issued++;
    else this._phase = "done";
    return pt;
  }
}

/** Cell size drawn for a press of a given pass. */
export function stepFor(pass: PassKind, grid: Grid): GridStep {
  return pass === "coarse" ? grid.coarse : grid.fine;
}

export const countRaster = (region: Region, grid: Grid = DEFAULT_GRID) => gridPoints(region, grid.fine, "raster").length;
export const countCoarse = (region: Region, grid: Grid = DEFAULT_GRID) => gridPoints(region, grid.coarse, "coarse").length;
