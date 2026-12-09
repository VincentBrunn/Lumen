// Stiffness metrics, classification, findings clustering, detection and comparisons.
import { circularMean, angleDiff, inRegion, surfaceDistance, wrapDeg } from "./geometry";
import { POCKETS } from "./phantom";
import { stepFor } from "./planner";
import type { Finding, GroundTruth, Grid, PocketId, Press, Region, Run, StiffClass, Thresholds } from "./types";

export const DEFAULT_THRESHOLDS: Thresholds = { stiffer: 1.5, softer: 0.7 };
/** A finding within this distance of a pocket centre counts as a hit. */
export const MATCH_RADIUS_MM = 15;

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = xs.toSorted((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function classify(rel: number, th: Thresholds = DEFAULT_THRESHOLDS): StiffClass {
  if (rel >= th.stiffer) return "stiffer";
  if (rel <= th.softer) return "softer";
  return "normal";
}

/**
 * relStiffness = stiffness ÷ median stiffness of cells classed normal in this run.
 * Circular, so iterate: start from the overall median, re-take the median of the normal set.
 */
export function normalReference(presses: Press[], th: Thresholds = DEFAULT_THRESHOLDS): number {
  const ks = presses.map((p) => p.stiffness).filter(Number.isFinite);
  let ref = median(ks);
  for (let i = 0; i < 4 && Number.isFinite(ref); i++) {
    const normal = ks.filter((k) => classify(k / ref, th) === "normal");
    if (!normal.length) break;
    ref = median(normal);
  }
  return ref;
}

/** Returns new press objects with relStiffness and cls filled in. */
export function withRelative(presses: Press[], th: Thresholds = DEFAULT_THRESHOLDS): Press[] {
  const ref = normalReference(presses, th);
  return presses.map((p) => {
    const rel = Number.isFinite(ref) && ref > 0 ? p.stiffness / ref : 1;
    return { ...p, relStiffness: +rel.toFixed(4), cls: classify(rel, th) };
  });
}

type Cell = { p: Press; w: number; h: number };

/** Connected clusters of stiffer / softer cells → findings. */
export function findClusters(presses: Press[], grid: Grid, groundTruth?: GroundTruth): Finding[] {
  const findings: Finding[] = [];
  // A coarse cell that has been refined is represented by its fine presses; keeping it would let
  // its 10 mm × 15° footprint bridge two nearby inclusions into one finding.
  const finer = presses.filter((p) => p.pass === "fine");
  const refined = (p: Press) =>
    p.pass === "coarse" &&
    finer.some((f) => Math.abs(f.x - p.x) <= grid.coarse.dx / 2 + 1e-6 && Math.abs(angleDiff(p.theta, f.theta)) <= grid.coarse.dth / 2 + 1e-6);
  for (const cls of ["stiffer", "softer"] as const) {
    const cells: Cell[] = presses
      .filter((p) => p.cls === cls && p.pass !== "calib" && !refined(p))
      .map((p) => {
        const s = stepFor(p.pass, grid);
        return { p, w: s.dx, h: s.dth };
      });
    const parent = cells.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < cells.length; i++)
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i];
        const b = cells[j];
        if (
          Math.abs(a.p.x - b.p.x) <= (a.w + b.w) / 2 + 0.01 &&
          Math.abs(angleDiff(a.p.theta, b.p.theta)) <= (a.h + b.h) / 2 + 0.01
        )
          parent[find(i)] = find(j);
      }
    const groups = new Map<number, Cell[]>();
    cells.forEach((c, i) => {
      const r = find(i);
      groups.set(r, [...(groups.get(r) ?? []), c]);
    });
    for (const g of groups.values()) {
      // Prefer the finest evidence available.
      const fine = g.filter((c) => c.p.pass !== "coarse");
      const use = fine.length ? fine : g;
      const ws = use.map((c) => Math.abs(Math.log(c.p.relStiffness ?? 1)) + 1e-3);
      const wsum = ws.reduce((a, b) => a + b, 0);
      const x = use.reduce((a, c, i) => a + c.p.x * ws[i], 0) / wsum;
      const theta = circularMean(use.map((c) => c.p.theta), ws);
      const xs0 = Math.min(...use.map((c) => c.p.x - c.w / 2));
      const xs1 = Math.max(...use.map((c) => c.p.x + c.w / 2));
      const dths = use.map((c) => angleDiff(theta, c.p.theta));
      const th0 = Math.min(...use.map((c, i) => dths[i] - c.h / 2));
      const th1 = Math.max(...use.map((c, i) => dths[i] + c.h / 2));
      const meanRel = use.reduce((a, c) => a + (c.p.relStiffness ?? 1), 0) / use.length;
      const near = nearestPocket(x, theta);
      const f: Finding = {
        cls,
        x: +x.toFixed(1),
        theta: +wrapDeg(theta).toFixed(1),
        extentX: +(xs1 - xs0).toFixed(1),
        extentTheta: +(th1 - th0).toFixed(1),
        meanRel: +meanRel.toFixed(2),
        cells: g.length,
        nearestPocket: near.id,
      };
      if (groundTruth) f.locErr_mm = +near.dist.toFixed(1);
      findings.push(f);
    }
  }
  return findings.toSorted((a, b) => a.x - b.x || a.theta - b.theta);
}

export function nearestPocket(x: number, theta: number): { id: PocketId; dist: number } {
  let best = { id: 1 as PocketId, dist: Infinity };
  for (const p of POCKETS) {
    const d = surfaceDistance(x, theta, p.x, p.theta);
    if (d < best.dist) best = { id: p.id, dist: d };
  }
  return best;
}

export const pocketsInRegion = (region: Region) => POCKETS.filter((p) => inRegion(p.x, p.theta, region));

export type Detection = {
  hard: { hits: number; misses: number; falseAlarms: number };
  soft: { hits: number; misses: number; falseAlarms: number };
  locErrs: number[];
  /** Per pocket outcome. */
  perPocket: { id: PocketId; truth: string; outcome: "hit" | "miss" | "correct-normal" | "false-alarm" }[];
};

/** Hits, misses and false alarms of one run against its ground truth. */
export function detection(run: Pick<Run, "findings" | "groundTruth" | "region">): Detection | null {
  const gt = run.groundTruth;
  if (!gt) return null;
  const out: Detection = {
    hard: { hits: 0, misses: 0, falseAlarms: 0 },
    soft: { hits: 0, misses: 0, falseAlarms: 0 },
    locErrs: [],
    perPocket: [],
  };
  const used = new Set<Finding>();
  for (const pk of pocketsInRegion(run.region)) {
    const truth = gt[pk.id];
    const want = truth === "hard" ? "stiffer" : truth === "soft" || truth === "empty" ? "softer" : null;
    const near = run.findings
      .filter((f) => surfaceDistance(f.x, f.theta, pk.x, pk.theta) <= MATCH_RADIUS_MM)
      .toSorted((a, b) => surfaceDistance(a.x, a.theta, pk.x, pk.theta) - surfaceDistance(b.x, b.theta, pk.x, pk.theta));
    if (want) {
      const bucket = want === "stiffer" ? out.hard : out.soft;
      const m = near.find((f) => f.cls === want);
      if (m) {
        bucket.hits++;
        used.add(m);
        out.locErrs.push(surfaceDistance(m.x, m.theta, pk.x, pk.theta));
        out.perPocket.push({ id: pk.id, truth, outcome: "hit" });
      } else {
        bucket.misses++;
        out.perPocket.push({ id: pk.id, truth, outcome: "miss" });
      }
    } else {
      out.perPocket.push({ id: pk.id, truth, outcome: near.length ? "false-alarm" : "correct-normal" });
    }
  }
  for (const f of run.findings) {
    if (used.has(f)) continue;
    (f.cls === "stiffer" ? out.hard : out.soft).falseAlarms++;
  }
  return out;
}

export type DetectionSummary = {
  runs: number;
  hard: { hits: number; misses: number; falseAlarms: number; rate: number };
  soft: { hits: number; misses: number; falseAlarms: number; rate: number };
  meanLocErr: number;
  adaptive: { runs: number; meanPresses: number; meanMinutes: number };
  raster: { runs: number; meanPresses: number; meanMinutes: number };
};

export function detectionSummary(runs: Run[]): DetectionSummary {
  const scans = runs.filter((r) => r.mode !== "calib");
  // Only completed scans are scored: a run stopped early never reached some pockets.
  const ds = scans.filter((r) => (r.outcome ?? "complete") === "complete").map((r) => detection(r)).filter((d): d is Detection => !!d);
  const sum = (k: "hard" | "soft") => {
    const hits = ds.reduce((a, d) => a + d[k].hits, 0);
    const misses = ds.reduce((a, d) => a + d[k].misses, 0);
    const falseAlarms = ds.reduce((a, d) => a + d[k].falseAlarms, 0);
    return { hits, misses, falseAlarms, rate: hits + misses ? hits / (hits + misses) : NaN };
  };
  const errs = ds.flatMap((d) => d.locErrs);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const byMode = (m: "adaptive" | "raster") => {
    const rs = scans.filter((r) => r.mode === m && r.outcome !== "error");
    return { runs: rs.length, meanPresses: mean(rs.map((r) => r.presses.length)), meanMinutes: mean(rs.map((r) => r.duration_s / 60)) };
  };
  return { runs: ds.length, hard: sum("hard"), soft: sum("soft"), meanLocErr: mean(errs), adaptive: byMode("adaptive"), raster: byMode("raster") };
}

export type Comparison = {
  adaptive: { presses: number; minutes: number };
  raster: { presses: number; minutes: number };
  ratio: number; // raster presses ÷ adaptive presses
  timeRatio: number;
  sameInclusions: boolean;
  matched: number;
  onlyRaster: Finding[];
  onlyAdaptive: Finding[];
};

/** Do two runs find the same inclusions (same class, centres within MATCH_RADIUS_MM)? */
export function compareRuns(adaptive: Run, raster: Run): Comparison {
  const match = (a: Finding[], b: Finding[]) =>
    a.filter((f) => !b.some((g) => g.cls === f.cls && surfaceDistance(f.x, f.theta, g.x, g.theta) <= MATCH_RADIUS_MM));
  const onlyRaster = match(raster.findings, adaptive.findings);
  const onlyAdaptive = match(adaptive.findings, raster.findings);
  const ap = adaptive.presses.length;
  const rp = raster.presses.length;
  return {
    adaptive: { presses: ap, minutes: adaptive.duration_s / 60 },
    raster: { presses: rp, minutes: raster.duration_s / 60 },
    ratio: ap ? rp / ap : NaN,
    timeRatio: adaptive.duration_s ? raster.duration_s / adaptive.duration_s : NaN,
    sameInclusions: onlyRaster.length === 0 && onlyAdaptive.length === 0,
    matched: raster.findings.length - onlyRaster.length,
    onlyRaster,
    onlyAdaptive,
  };
}

export type CalibStats = {
  n: number;
  mean: number;
  sd: number;
  cvPct: number;
  min: number;
  max: number;
  /** Linear drift of stiffness over the series, % of mean per 10 presses. */
  driftPctPer10: number;
  series: { i: number; k: number }[];
};

export function calibStats(presses: Press[]): CalibStats {
  const ks = presses.map((p) => p.stiffness).filter(Number.isFinite);
  const n = ks.length;
  const mean = ks.reduce((a, b) => a + b, 0) / (n || 1);
  const sd = Math.sqrt(ks.reduce((a, k) => a + (k - mean) ** 2, 0) / Math.max(1, n - 1));
  let slope = 0;
  if (n > 1) {
    const xs = ks.map((_, i) => i);
    const mx = (n - 1) / 2;
    slope = xs.reduce((a, x, i) => a + (x - mx) * (ks[i] - mean), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  }
  return {
    n,
    mean,
    sd,
    cvPct: mean ? (100 * sd) / mean : NaN,
    min: n ? Math.min(...ks) : NaN,
    max: n ? Math.max(...ks) : NaN,
    driftPctPer10: mean ? (100 * slope * 10) / mean : 0,
    series: ks.map((k, i) => ({ i, k })),
  };
}

/** Presses saved by adaptive vs a raster over the same region. */
export const pressesSaved = (adaptivePresses: number, rasterPresses: number) => Math.max(0, rasterPresses - adaptivePresses);
