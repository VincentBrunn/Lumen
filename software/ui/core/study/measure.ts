// Task 02b B2: simulate one condition and seed in both modes and measure it.
// SIMULATION ONLY. Pure: the same Condition and seed always give the same numbers.
import { angleDiff, surfaceDistance } from "../src/geometry";
import { DEFAULT_PHANTOM, pocketTarget } from "../src/phantom";
import { DEFAULT_LIMITS, simulateRun } from "../src/simrun";
import { MATCH_RADIUS_MM, compareRuns, detection, normalReference, pocketsInRegion } from "../src/metrics";
import type { Finding, Grid, PhantomConfig, Run, ScanConfig } from "../src/types";
import { COARSE, DOC, FINE, REGIONS, contentsOf, type Condition } from "./design";
import { simulateAdaptiveMargin } from "./margin";
import { withOverrides } from "./overrides";

/** Constant start time: the wall clock never reaches the data (core observation O4). */
export const STARTED_AT = "2026-11-24T00:00:00.000Z";
/** A run whose share of presses classed abnormal is above this is flagged (core finding F1). */
export const SHARE_FLAG = 0.45;

export const phantomFor = (c: Condition, seed: number): PhantomConfig => ({
  ...DEFAULT_PHANTOM,
  seed,
  contents: contentsOf(c.contents),
  spread: DOC.spread * c.spreadMult,
  noise: DOC.noise * c.noiseMult,
  forceNoise: DOC.forceNoise,
  driftPer100: c.drift ? DOC.driftPer100 : 0,
});

export const gridFor = (c: Condition): Grid => ({ coarse: COARSE[c.coarse], fine: FINE });

export const configFor = (c: Condition, mode: "adaptive" | "raster"): ScanConfig => ({
  mode,
  region: REGIONS[c.region],
  grid: gridFor(c),
  limits: DEFAULT_LIMITS,
  thresholds: { stiffer: c.stiffer, softer: c.softer },
  groundTruth: contentsOf(c.contents),
});

/** Key of everything a raster run depends on (not the margin or the coarse grid). */
export const rasterKey = (c: Condition, seed: number) =>
  JSON.stringify([c.region, c.contents, c.spreadMult, c.noiseMult, c.drift, c.stiffer, c.softer, c.hardRel, c.softRel, c.diameter, c.shiftX, c.shiftTheta, seed]);
/** Key of what an adaptive run adds to its raster key. */
export const variantKey = (c: Condition) => JSON.stringify([c.margin, c.coarse]);

export type PocketRow = {
  pocket: number;
  truth: string;
  /** True relative stiffness at the pocket centre for this phantom (contents ratio; plugs ±2.5 %). */
  target_rel: number;
  outcome: string;
  loc_err_mm: number | null;
  /** Mean relStiffness of the matched finding (the contrast the simulated presses read; core observation O1). */
  finding_rel: number | null;
  /** relStiffness and class of the press at the pocket centre, if this run pressed it. */
  centre_rel: number | null;
  centre_cls: string | null;
  /**
   * Adaptive runs: fine-pass presses inside the pocket (surface distance to its centre ≤ its
   * radius). 0 means no coarse cell on the lump was flagged, so the lump was never refined.
   * null for raster runs, which have no coarse and fine passes. (Review round 2. The centre press
   * cannot tell this: pocket 4's centre is itself a default coarse point.)
   */
  fine_in_pocket: number | null;
};

export type ModeMetrics = {
  presses: number;
  minutes: number;
  coarse_presses: number;
  fine_presses: number;
  flagged: number | null;
  abnormal_share: number;
  ref_k: number;
  findings: number;
  stiffer_findings: number;
  softer_findings: number;
  hard_targets: number;
  hard_hits: number;
  hard_misses: number;
  hard_fa: number;
  soft_targets: number;
  soft_hits: number;
  soft_misses: number;
  soft_fa: number;
  loc_err_mean: number | null;
  loc_err_max: number | null;
  /** Every non-normal pocket in the region hit, and no false alarm. */
  all_correct: boolean;
  pockets: PocketRow[];
};

export type PairMetrics = {
  ratio: number;
  time_ratio: number;
  same_inclusions: boolean;
  matched: number;
  only_raster: number;
  only_adaptive: number;
  /** Every pocket in the region has the same outcome (hit, miss, false alarm, correct normal) in both modes. */
  same_outcomes: boolean;
};

const r4 = (v: number) => (Number.isFinite(v) ? +v.toFixed(4) : NaN);

const WANT: Record<string, Finding["cls"] | null> = { hard: "stiffer", soft: "softer", empty: "softer", normal: null };

export function measureRun(run: Pick<Run, "presses" | "findings" | "groundTruth" | "region" | "duration_s" | "phantom">, thresholds: ScanConfig["thresholds"], flagged: number | null): ModeMetrics {
  const det = detection(run);
  if (!det) throw new Error("run has no ground truth");
  const ps = run.presses;
  const adaptive = ps.some((p) => p.pass === "coarse");
  const pockets: PocketRow[] = pocketsInRegion(run.region).map((pk) => {
    const truth = run.groundTruth![pk.id];
    const want = WANT[truth];
    // Same rule as core `detection`: the nearest finding of the wanted class within 15 mm.
    const match = want
      ? run.findings
          .filter((f) => f.cls === want && surfaceDistance(f.x, f.theta, pk.x, pk.theta) <= MATCH_RADIUS_MM)
          .toSorted((a, b) => surfaceDistance(a.x, a.theta, pk.x, pk.theta) - surfaceDistance(b.x, b.theta, pk.x, pk.theta))[0]
      : undefined;
    const outcome = det.perPocket.find((p) => p.id === pk.id)!.outcome;
    if (want && (outcome === "hit") !== !!match) throw new Error(`matching disagrees with core detection at pocket ${pk.id}`);
    const centre = ps.find((p) => Math.abs(p.x - pk.x) < 1e-6 && Math.abs(angleDiff(p.theta, pk.theta)) < 1e-6);
    return {
      pocket: pk.id,
      truth,
      target_rel: r4(pocketTarget(run.phantom!, pk.id)),
      outcome,
      loc_err_mm: match ? r4(surfaceDistance(match.x, match.theta, pk.x, pk.theta)) : null,
      finding_rel: match ? match.meanRel : null,
      centre_rel: centre?.relStiffness ?? null,
      centre_cls: centre?.cls ?? null,
      fine_in_pocket: adaptive ? ps.filter((p) => p.pass === "fine" && surfaceDistance(p.x, p.theta, pk.x, pk.theta) <= pk.diameter / 2 + 1e-9).length : null,
    };
  });
  const errs = det.locErrs;
  const hardTargets = pockets.filter((p) => p.truth === "hard").length;
  const softTargets = pockets.filter((p) => p.truth === "soft" || p.truth === "empty").length;
  return {
    presses: ps.length,
    minutes: r4(run.duration_s / 60),
    coarse_presses: ps.filter((p) => p.pass === "coarse").length,
    fine_presses: ps.filter((p) => p.pass === "fine" || p.pass === "raster").length,
    flagged,
    abnormal_share: r4(ps.filter((p) => p.cls !== "normal").length / Math.max(1, ps.length)),
    ref_k: r4(normalReference(ps, thresholds)),
    findings: run.findings.length,
    stiffer_findings: run.findings.filter((f) => f.cls === "stiffer").length,
    softer_findings: run.findings.filter((f) => f.cls === "softer").length,
    hard_targets: hardTargets,
    hard_hits: det.hard.hits,
    hard_misses: det.hard.misses,
    hard_fa: det.hard.falseAlarms,
    soft_targets: softTargets,
    soft_hits: det.soft.hits,
    soft_misses: det.soft.misses,
    soft_fa: det.soft.falseAlarms,
    loc_err_mean: errs.length ? r4(errs.reduce((a, b) => a + b, 0) / errs.length) : null,
    loc_err_max: errs.length ? r4(Math.max(...errs)) : null,
    all_correct: det.hard.misses + det.soft.misses + det.hard.falseAlarms + det.soft.falseAlarms === 0,
    pockets,
  };
}

export function comparePair(adaptive: Run, raster: Run, a: ModeMetrics, r: ModeMetrics): PairMetrics {
  const cmp = compareRuns(adaptive, raster);
  return {
    ratio: r4(cmp.ratio),
    time_ratio: r4(cmp.timeRatio),
    same_inclusions: cmp.sameInclusions,
    matched: cmp.matched,
    only_raster: cmp.onlyRaster.length,
    only_adaptive: cmp.onlyAdaptive.length,
    same_outcomes: a.pockets.every((p, i) => p.outcome === r.pockets[i].outcome),
  };
}

export type UnitInput = { seed: number; c: Condition; variants: Condition[] };
export type UnitOutput = { raster: ModeMetrics; variants: { adaptive: ModeMetrics; pair: PairMetrics }[] };

/**
 * One raster run and every adaptive variant (margin × coarse grid) that shares its wall,
 * thresholds and seed. Raster and adaptive use the same seed, so the wall (spread field, plug
 * values) is the same: a comparison paired on the wall. The press noise is NOT matched position by
 * position: each run draws it from one seeded stream in press order, so a given wall position
 * gets different noise in the two modes (only the very first press coincides).
 */
export function runUnit(u: UnitInput): UnitOutput {
  const { c, seed } = u;
  return withOverrides({ hardRel: c.hardRel, softRel: c.softRel, diameter: c.diameter, shiftX: c.shiftX, shiftTheta: c.shiftTheta }, () => {
    const phantom = phantomFor(c, seed);
    const th = { stiffer: c.stiffer, softer: c.softer };
    const raster = simulateRun(configFor(c, "raster"), { phantom, seed, startedAt: STARTED_AT });
    const rm = measureRun(raster, th, null);
    const variants = u.variants.map((v) => {
      const adaptive = simulateAdaptiveMargin(configFor(v, "adaptive"), { phantom, seed, startedAt: STARTED_AT }, v.margin);
      const am = measureRun(adaptive, th, adaptive.flagged);
      return { adaptive: am, pair: comparePair({ ...adaptive, id: "adaptive" }, raster, am, rm) };
    });
    return { raster: rm, variants };
  });
}
