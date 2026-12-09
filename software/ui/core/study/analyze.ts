// Task 02b B3: analysis of the simulated study. Reads docs/study/data/*.csv (written by B2's
// `npm run study`) and returns every number the report uses. SIMULATION ONLY.
//
// Pure: the same CSVs give the same object, byte for byte (seeded bootstrap, no clock).
// Written by report-run.ts to docs/study/data/analysis/ (analysis.json + conditions.csv).
//
// Nothing is rounded here (review round 1): values keep full precision and are rounded once, where
// they are printed. Units of observation, also from review round 1:
//   - A Wilson interval is only put on counts of independent walls (or pockets on distinct walls).
//   - Pools over conditions that reuse the same seeds or simulations are tallies (k, n, share)
//     with no interval: they describe this design, they do not estimate a population rate.
//   - The strength experiment crosses hard and soft levels on the same 30 walls, so a hard pocket's
//     outcome repeats under each soft level (and the reverse). Each lump is therefore read at the
//     baseline level of the other kind (`STRENGTH_BASE`), never pooled over it.
// Review round 2: `describe(obs, false)` is the pooled form. It is used wherever a group holds
// several conditions on the same walls (the cross-experiment pools, and the demo sector's
// all-combinations sweep: 64 contents × the same 30 seeds). There every proportion has lo = hi =
// null and every mean has no bootstrap interval, so the renderer cannot print one.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { group, mean, median, sum } from "d3-array";
import { autoType, csvParse } from "d3-dsv";
import { CONTENT_REL, POCKETS, pocketWeight } from "../src/phantom";
import { gridPoints } from "../src/planner";
import { inRegion, surfaceDistance } from "../src/geometry";
import { COARSE } from "./design";
import { BOOTSTRAP_B, bootstrap as bootstrapCI, mcnemarExact, summary, tally, wilson as wilsonCI, type CI, type Prop } from "./stats";

/**
 * Simulator assumptions that are literals inside core functions, not exported constants, quoted
 * in the report's limits (Q7). test/study-analysis.test.ts checks each against core's behaviour,
 * so they cannot drift from the code unnoticed.
 */
export const MODEL_LITERALS = {
  /** physics.ts simulatePress: `gap = 1.0 + rng.uniform(0, 0.6)`, the tip's start distance from the wall. */
  standoff_mm: { min: 1.0, max: 1.6 },
  /** phantom.ts pocketTarget: a normal plug's target is `1 + 0.025 · N(0, 1)`. */
  normal_plug_sd: 0.025,
  /** phantom.ts spreadField: hashed lattice pitch, equal to the fine grid, so each fine press sees its own value. */
  spread_lattice: { dx_mm: 5, dth_deg: 5 },
};

export type Region = "full" | "section" | "demo";
export const REGION_ORDER: Region[] = ["full", "section", "demo"];
export const REGION_LABEL: Record<Region, string> = {
  full: "Full tube (x 0–150 mm, 360°)",
  section: "100 mm section (x 20–120 mm, 360°)",
  demo: "Demo sector (x 25–85 mm, θ 210–300°)",
};

export type TaskRow = {
  task_id: string;
  experiment: string;
  condition: string;
  region: Region;
  contents: string;
  spread_mult: number;
  noise_mult: number;
  drift: boolean;
  stiffer_threshold: number;
  softer_threshold: number;
  margin: number;
  coarse: "default" | "coarser" | "finer";
  hard_rel: number;
  soft_rel: number;
  diameter_mm: number;
  /** Rigid shift of every pocket centre against the scan lattice (alignment experiment; else 0). */
  shift_x_mm: number;
  shift_theta_deg: number;
  seed: number;
};
export type RunRow = {
  task_id: string;
  mode: "adaptive" | "raster";
  sim_id: string;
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
  all_correct: boolean;
  share_flag: boolean;
};
export type PairRow = {
  task_id: string;
  presses_adaptive: number;
  presses_raster: number;
  minutes_adaptive: number;
  minutes_raster: number;
  ratio: number;
  time_ratio: number;
  same_inclusions: boolean;
  matched: number;
  only_raster: number;
  only_adaptive: number;
  same_outcomes: boolean;
};
export type PocketRow = {
  task_id: string;
  mode: "adaptive" | "raster";
  pocket: number;
  truth: "hard" | "soft" | "empty" | "normal";
  target_rel: number;
  outcome: "hit" | "miss" | "false-alarm" | "correct-normal";
  loc_err_mm: number | null;
  finding_rel: number | null;
  centre_rel: number | null;
  centre_cls: string | null;
  /** Adaptive: fine-pass presses inside the pocket radius (0 = the lump was never refined). Raster: null. */
  fine_in_pocket: number | null;
};

/** One study task with both runs, the pair and its pockets. */
export type Obs = { t: TaskRow; p: PairRow; a: RunRow; s: RunRow; pa: PocketRow[]; ps: PocketRow[] };

export type Checksums = Record<string, { rows: number; sha256: string }>;

/**
 * Read the four CSVs. Each file is hashed as read and must match the SHA-256 that `npm run study`
 * recorded in study.json, so an analysis can never be rendered from a stale or edited CSV next to
 * a manifest that describes other data (review round 1). Returns the hashes it computed.
 */
export function load(dir: string, expected?: Checksums): { obs: Obs[]; checksums: Checksums } {
  const checksums: Checksums = {};
  const read = <T>(name: string): T[] => {
    const text = readFileSync(resolve(dir, name), "utf8");
    const sha256 = createHash("sha256").update(text).digest("hex");
    checksums[name] = { rows: text.split("\n").length - 2, sha256 };
    const want = expected?.[name]?.sha256;
    if (expected && want !== sha256)
      throw new Error(`${name} does not match study.json (sha256 ${sha256.slice(0, 12)}…, study.json says ${want?.slice(0, 12) ?? "nothing"}…). Re-run \`npm run study -w @pm/core\` so data and manifest agree.`);
    return csvParse(text, autoType) as unknown as T[];
  };
  const tasks = read<TaskRow>("tasks.csv");
  const runs = read<RunRow>("runs.csv");
  const pairs = read<PairRow>("pairs.csv");
  const pockets = read<PocketRow>("pockets.csv");
  // autoType reads the seed-like ids "t00001" as strings already; task_id is a string throughout.
  const runBy = new Map<string, RunRow>(runs.map((x) => [`${x.task_id}|${x.mode}`, x]));
  const pairBy = new Map<string, PairRow>(pairs.map((x) => [x.task_id, x]));
  const pockBy = group(pockets, (x) => x.task_id, (x) => x.mode);
  const obs = tasks.map((t) => ({
    t,
    p: pairBy.get(t.task_id)!,
    a: runBy.get(`${t.task_id}|adaptive`)!,
    s: runBy.get(`${t.task_id}|raster`)!,
    pa: pockBy.get(t.task_id)?.get("adaptive") ?? [],
    ps: pockBy.get(t.task_id)?.get("raster") ?? [],
  }));
  return { obs, checksums };
}

/** Raster ÷ adaptive presses from the integer counts (pairs.csv stores the ratio to 4 decimals). */
const ratioOf = (o: Obs) => o.s.presses / o.a.presses;
const timeRatioOf = (o: Obs) => o.s.minutes / o.a.minutes;

/** Baseline level of the other lump kind at which a lump of this kind is read in the strength experiment. */
export const STRENGTH_BASE = { hard_rel: 3, soft_rel: 0.5 } as const;
/**
 * Count a pocket of a strength-experiment task once: a hard pocket where soft is at its baseline,
 * a soft (or empty) pocket where hard is, a normal plug where both are. Other experiments: always.
 */
const countedOnce = (t: TaskRow, truth: PocketRow["truth"]): boolean => {
  if (t.experiment !== "strength") return true;
  const softBase = t.soft_rel === STRENGTH_BASE.soft_rel;
  const hardBase = t.hard_rel === STRENGTH_BASE.hard_rel;
  return truth === "hard" ? softBase : truth === "normal" ? softBase && hardBase : hardBase;
};

const STIFFER: PocketRow["truth"][] = ["hard"];
const SOFTER: PocketRow["truth"][] = ["soft", "empty"];
const hitsOf = (ps: PocketRow[], truths: PocketRow["truth"][]) => {
  const tg = ps.filter((x) => truths.includes(x.truth));
  return { k: tg.filter((x) => x.outcome === "hit").length, n: tg.length };
};
const fa = (x: RunRow) => x.hard_fa + x.soft_fa;
/** False alarms by class: "stiffer than normal" (hard_fa) or "softer than normal" (soft_fa) findings
 *  left unmatched after each pocket takes its nearest finding of its class within 15 mm
 *  (core `detection`, ui/core/src/metrics.ts). */
const faStiffer = (x: RunRow) => x.hard_fa;
const faSofter = (x: RunRow) => x.soft_fa;
/** Pockets whose outcome differs between modes, by direction. `once`: see `countedOnce`. */
function pocketDiffs(o: Obs, once = false) {
  let compared = 0;
  let adaptiveMissed = 0; // raster hit, adaptive did not
  let rasterMissed = 0; // adaptive hit, raster did not
  let otherDiff = 0;
  const rasterBy = new Map(o.ps.map((x) => [x.pocket, x.outcome]));
  for (const x of o.pa) {
    if (once && !countedOnce(o.t, x.truth)) continue;
    const y = rasterBy.get(x.pocket);
    if (y === undefined) continue;
    compared++;
    if (y === x.outcome) continue;
    if (y === "hit" && x.outcome !== "hit") adaptiveMissed++;
    else if (x.outcome === "hit" && y !== "hit") rasterMissed++;
    else otherDiff++;
  }
  return { compared, adaptiveMissed, rasterMissed, otherDiff };
}
/** Pocket comparisons over a set of tasks, each strength-experiment lump counted once. */
function pocketsOnce(obs: Obs[]) {
  const d = obs.map((o) => pocketDiffs(o, true));
  return { compared: sum(d, (x) => x.compared), adaptive_missed: sum(d, (x) => x.adaptiveMissed), raster_missed: sum(d, (x) => x.rasterMissed), other_diff: sum(d, (x) => x.otherDiff) };
}

/** A proportion over observations that are not independent: k, n and share, with lo = hi = null. */
const pooledProp = (k: number, n: number): Prop => ({ ...tally(k, n), lo: null, hi: null });
/** A mean over observations that are not independent: no bootstrap interval. */
const pooledMean = (values: number[]): CI => {
  const v = values.filter((x) => Number.isFinite(x));
  return { est: v.length ? mean(v)! : null, lo: null, hi: null, B: 0, n: v.length, degenerate: false };
};
/** True when every task in the group is its own wall (distinct phantom seeds). */
const distinctWalls = (obs: Obs[]) => new Set(obs.map((o) => o.t.seed)).size === obs.length;

/**
 * Everything the figures and tables need about one group of tasks.
 * `independent` (default): one condition on distinct walls; proportions get Wilson intervals and
 * means a bootstrap interval. `independent = false`: a pool over conditions that share walls;
 * the same counts and means with NO interval (lo = hi = null).
 */
export function describe(obs: Obs[], independent = true) {
  const wilson = independent ? wilsonCI : pooledProp;
  const bootstrap = independent ? bootstrapCI : pooledMean;
  const ratio = obs.map(ratioOf);
  const m = (mode: "a" | "s") => {
    const runs = obs.map((o) => o[mode]);
    const pk = obs.flatMap((o) => (mode === "a" ? o.pa : o.ps));
    const loc = pk.filter((x) => x.outcome === "hit" && x.loc_err_mm !== null).map((x) => x.loc_err_mm!);
    const normals = pk.filter((x) => x.truth === "normal");
    const st = hitsOf(pk, STIFFER);
    const so = hitsOf(pk, SOFTER);
    return {
      presses: summary(runs.map((x) => x.presses)),
      minutes: summary(runs.map((x) => x.minutes)),
      /** Simulated seconds per press, whole scan (moves included): minutes × 60 ÷ presses, mean over runs. */
      s_per_press: mean(runs, (x) => (x.minutes * 60) / x.presses)!,
      /** The run's normal reference stiffness (N/mm): lower for the longer scan when drift is on. */
      ref_k: summary(runs.map((x) => x.ref_k)),
      stiffer_hit: wilson(st.k, st.n),
      softer_hit: wilson(so.k, so.n),
      hard_hit: wilson(hitsOf(pk, ["hard"]).k, hitsOf(pk, ["hard"]).n),
      soft_hit: wilson(hitsOf(pk, ["soft"]).k, hitsOf(pk, ["soft"]).n),
      empty_hit: wilson(hitsOf(pk, ["empty"]).k, hitsOf(pk, ["empty"]).n),
      normal_plug_fa: wilson(normals.filter((x) => x.outcome === "false-alarm").length, normals.length),
      fa_per_run: bootstrap(runs.map(fa)),
      any_fa: wilson(runs.filter((x) => fa(x) > 0).length, runs.length),
      stiffer_fa_per_run: bootstrap(runs.map(faStiffer)),
      softer_fa_per_run: bootstrap(runs.map(faSofter)),
      stiffer_any_fa: wilson(runs.filter((x) => faStiffer(x) > 0).length, runs.length),
      softer_any_fa: wilson(runs.filter((x) => faSofter(x) > 0).length, runs.length),
      all_correct: wilson(runs.filter((x) => x.all_correct).length, runs.length),
      loc_err: summary(loc),
      share_flag: runs.filter((x) => x.share_flag).length,
      abnormal_share_max: Math.max(...runs.map((x) => x.abnormal_share)),
    };
  };
  const diffs = obs.map((o) => pocketDiffs(o));
  const noSame = obs.filter((o) => !o.p.same_inclusions);
  return {
    n: obs.length,
    ratio: summary(ratio),
    independent,
    ratio_mean_ci: bootstrap(ratio),
    time_ratio: summary(obs.map(timeRatioOf)),
    same_outcomes: wilson(obs.filter((o) => o.p.same_outcomes).length, obs.length),
    same_inclusions: wilson(obs.filter((o) => o.p.same_inclusions).length, obs.length),
    only_raster_mean: sum(obs, (o) => o.p.only_raster) / obs.length,
    only_adaptive_mean: sum(obs, (o) => o.p.only_adaptive) / obs.length,
    /** Of the tasks whose findings differ, how many differ only by raster's extra findings. */
    differ_only_raster_extra: wilson(noSame.filter((o) => o.p.only_adaptive === 0).length, noSame.length),
    pockets_adaptive_missed: sum(diffs, (d) => d.adaptiveMissed),
    pockets_raster_missed: sum(diffs, (d) => d.rasterMissed),
    pockets_other_diff: sum(diffs, (d) => d.otherDiff),
    adaptive: m("a"),
    raster: m("s"),
  };
}
export type Desc = ReturnType<typeof describe>;

const byRegion = <T>(f: (reg: Region) => T) => Object.fromEntries(REGION_ORDER.map((g) => [g, f(g)])) as Record<Region, T>;
const lumpsOf = (o: Obs) => o.a.hard_targets + o.a.soft_targets;

/** One flat row per condition, for conditions.csv. */
function flatRow(t: TaskRow, d: Desc) {
  const p = (x: Prop) => [x.k, x.n, x.rate, x.lo, x.hi] as const;
  const row: Record<string, string | number | boolean | null> = {
    experiment: t.experiment,
    region: t.region,
    condition: t.condition,
    contents: t.contents,
    spread_mult: t.spread_mult,
    noise_mult: t.noise_mult,
    drift: t.drift,
    stiffer_threshold: t.stiffer_threshold,
    softer_threshold: t.softer_threshold,
    margin: t.margin,
    coarse: t.coarse,
    hard_rel: t.hard_rel,
    soft_rel: t.soft_rel,
    diameter_mm: t.diameter_mm,
    shift_x_mm: t.shift_x_mm,
    shift_theta_deg: t.shift_theta_deg,
    n: d.n,
    ratio_median: d.ratio.median,
    ratio_p05: d.ratio.p05,
    ratio_p95: d.ratio.p95,
    ratio_min: d.ratio.min,
    ratio_max: d.ratio.max,
    time_ratio_median: d.time_ratio.median,
  };
  const props: [string, Prop][] = [
    ["same_outcomes", d.same_outcomes],
    ["same_inclusions", d.same_inclusions],
  ];
  for (const [mode, x] of [["adaptive", d.adaptive], ["raster", d.raster]] as const) {
    row[`${mode}_presses_median`] = x.presses.median;
    row[`${mode}_presses_min`] = x.presses.min;
    row[`${mode}_presses_max`] = x.presses.max;
    row[`${mode}_minutes_median`] = x.minutes.median;
    row[`${mode}_minutes_min`] = x.minutes.min;
    row[`${mode}_minutes_max`] = x.minutes.max;
    props.push(
      [`${mode}_stiffer_hit`, x.stiffer_hit],
      [`${mode}_softer_hit`, x.softer_hit],
      [`${mode}_any_fa`, x.any_fa],
      [`${mode}_stiffer_any_fa`, x.stiffer_any_fa],
      [`${mode}_softer_any_fa`, x.softer_any_fa],
      [`${mode}_all_correct`, x.all_correct],
    );
    for (const [name, ci] of [["fa_per_run", x.fa_per_run], ["stiffer_fa_per_run", x.stiffer_fa_per_run], ["softer_fa_per_run", x.softer_fa_per_run]] as const) {
      row[`${mode}_${name}`] = ci.est;
      row[`${mode}_${name}_lo`] = ci.lo;
      row[`${mode}_${name}_hi`] = ci.hi;
    }
    row[`${mode}_loc_err_median`] = x.loc_err.median;
    row[`${mode}_loc_err_p95`] = x.loc_err.p95;
    row[`${mode}_share_flag`] = x.share_flag;
  }
  for (const [name, x] of props) {
    const [k, n, rate, lo, hi] = p(x);
    row[`${name}_k`] = k;
    row[`${name}_n`] = n;
    row[`${name}_rate`] = rate;
    row[`${name}_lo`] = lo;
    row[`${name}_hi`] = hi;
  }
  row.only_raster_mean = d.only_raster_mean;
  row.only_adaptive_mean = d.only_adaptive_mean;
  row.pockets_adaptive_missed = d.pockets_adaptive_missed;
  row.pockets_raster_missed = d.pockets_raster_missed;
  return row;
}

export function analyze(dataDir: string) {
  const study = JSON.parse(readFileSync(resolve(dataDir, "study.json"), "utf8"));
  if (!study.files) throw new Error("study.json has no file checksums: re-run `npm run study -w @pm/core`");
  const { obs: all, checksums } = load(dataDir, study.files as Checksums);
  const ex = (name: string) => all.filter((o) => o.t.experiment === name);
  const where = (obs: Obs[], f: (t: TaskRow) => boolean) => obs.filter((o) => f(o.t));

  // ---- per condition -------------------------------------------------------------------------
  const condGroups = group(all, (o) => o.t.experiment, (o) => o.t.region, (o) => o.t.condition);
  const conditions: { t: TaskRow; d: Desc }[] = [];
  for (const [e, regs] of condGroups)
    for (const [reg, conds] of regs)
      for (const [c, obs] of conds) {
        if (!distinctWalls(obs)) throw new Error(`condition ${e}|${reg}|${c} repeats a seed: its intervals would not be on independent walls`);
        conditions.push({ t: obs[0].t, d: describe(obs) });
      }
  const cond = (e: string, reg: Region, f: (t: TaskRow) => boolean) =>
    conditions.filter((x) => x.t.experiment === e && x.t.region === reg && f(x.t));

  // ---- counts --------------------------------------------------------------------------------
  const sims = new Set(all.flatMap((o) => [o.a.sim_id, o.s.sim_id]));
  const counts = {
    tasks: all.length,
    runs: all.length * 2,
    distinct_simulations: sims.size,
    pockets_scored: sum(all, (o) => o.pa.length + o.ps.length),
    conditions: conditions.length,
    by_experiment: Object.fromEntries([...group(all, (o) => o.t.experiment)].map(([e, v]) => [e, v.length])),
  };

  // ---- Q1: size and drivers of the adaptive advantage -----------------------------------------
  const wilson = wilsonCI;
  const bootstrap = bootstrapCI;
  const baseline = byRegion((g) => describe(where(ex("baseline"), (t) => t.region === g)));
  const contentsAll = ex("contents_all");
  const byLumps = byRegion((g) => {
    const obs = where(contentsAll, (t) => t.region === g);
    const ks = [...new Set(obs.map(lumpsOf))].toSorted((a, b) => a - b);
    return ks.map((k) => {
      const o = obs.filter((x) => lumpsOf(x) === k);
      // Full tube and section: one wall per combination, so each run is an independent wall.
      // Demo sector: every combination is run on the same 30 seeds, so a stratum is a pool over
      // conditions on shared walls. It gets counts and a mean with no interval, plus the number of
      // walls on which every combination agreed (the independent unit; review round 2).
      const independent = distinctWalls(o);
      const P = independent ? wilson : pooledProp;
      const bySeed = [...group(o, (x) => x.t.seed).values()];
      return {
        lumps: k,
        n: o.length,
        combinations: new Set(o.map((x) => x.t.contents)).size,
        walls: bySeed.length,
        independent,
        ratio: summary(o.map(ratioOf)),
        ratio_mean_ci: independent ? bootstrap(o.map(ratioOf)) : pooledMean(o.map(ratioOf)),
        adaptive_presses_mean: sum(o, (x) => x.a.presses) / o.length,
        raster_presses: median(o, (x) => x.s.presses),
        same_outcomes: P(o.filter((x) => x.p.same_outcomes).length, o.length),
        all_correct_adaptive: P(o.filter((x) => x.a.all_correct).length, o.length),
        walls_all_same_outcomes: wilson(bySeed.filter((v) => v.every((x) => x.p.same_outcomes)).length, bySeed.length),
        walls_all_correct_adaptive: wilson(bySeed.filter((v) => v.every((x) => x.a.all_correct)).length, bySeed.length),
        share_flag_adaptive: o.filter((x) => x.a.share_flag).length,
      };
    });
  });
  const contentsAllDesc = byRegion((g) => {
    const obs = where(contentsAll, (t) => t.region === g);
    return describe(obs, distinctWalls(obs));
  });
  // Cost of one more lump: the step in mean adaptive presses from k to k + 1 non-normal pockets.
  // Review round 2: this used to be an OLS slope with a bootstrap CI (60.2–60.5 on the full tube).
  // The relation is not straight (the steps shrink as lumps are added and refine patches start to
  // share cells), and the list of combinations is exhaustive, so that interval described the fit,
  // not the cost of a lump. The steps themselves are printed instead.
  const pressesPerLump = byRegion((g) => {
    const rows = byLumps[g];
    const steps = rows.slice(1).map((d, i) => ({ from: rows[i].lumps, to: d.lumps, presses: d.adaptive_presses_mean - rows[i].adaptive_presses_mean }));
    const v = steps.map((x) => x.presses);
    return { steps, min: Math.min(...v), max: Math.max(...v), first: v[0], last: v[v.length - 1], mean: mean(v)! };
  });
  // Cost of one lump by kind: mean adaptive presses with exactly one non-normal pocket in the region,
  // by its kind, against none. (A per-kind regression slope would be confounded: in all
  // combinations the counts of the kinds are negatively correlated.)
  const kindEffect = byRegion((g) => {
    const obs = where(contentsAll, (t) => t.region === g);
    const none = obs.filter((o) => lumpsOf(o) === 0);
    const out: Record<string, { n: number; presses_mean: number | null }> = { none: { n: none.length, presses_mean: sum(none, (o) => o.a.presses) / none.length } };
    for (const kind of ["hard", "soft", "empty"] as const) {
      const one = obs.filter((o) => lumpsOf(o) === 1 && o.pa.some((p) => p.truth === kind));
      out[kind] = { n: one.length, presses_mean: one.length ? sum(one, (o) => o.a.presses) / one.length : null };
    }
    return out;
  });
  // F1 (normal reference collapse) in contents_all: does a share-flagged run lose accuracy?
  const f1 = byRegion((g) => {
    const obs = where(contentsAll, (t) => t.region === g);
    const flagged = obs.filter((o) => o.a.share_flag);
    const ok = obs.filter((o) => !o.a.share_flag);
    // Tallies: in the demo sector the flagged runs are many combinations on the same 30 walls.
    return {
      flagged_runs: flagged.length,
      n: obs.length,
      all_correct_flagged: tally(flagged.filter((o) => o.a.all_correct).length, flagged.length),
      all_correct_unflagged: tally(ok.filter((o) => o.a.all_correct).length, ok.length),
      same_outcomes_flagged: tally(flagged.filter((o) => o.p.same_outcomes).length, flagged.length),
      abnormal_share_max: Math.max(...obs.map((o) => o.a.abnormal_share)),
    };
  });
  const shareFlagByExperiment = Object.fromEntries(
    [...group(all, (o) => o.t.experiment)].map(([e, v]) => [e, { adaptive: v.filter((o) => o.a.share_flag).length, raster: v.filter((o) => o.s.share_flag).length, tasks: v.length }]),
  );

  // Planner: margin × coarse grid (noise 1× unless said).
  const planner = byRegion((g) =>
    cond("planner", g, () => true).map(({ t, d }) => ({
      margin: t.margin,
      coarse: t.coarse,
      noise: t.noise_mult,
      n: d.n,
      ratio: d.ratio,
      adaptive_presses: d.adaptive.presses,
      adaptive_minutes: d.adaptive.minutes,
      raster_presses: d.raster.presses.median,
      same_outcomes: d.same_outcomes,
      same_inclusions: d.same_inclusions,
      adaptive_all_correct: d.adaptive.all_correct,
      adaptive_fa_per_run: d.adaptive.fa_per_run,
      adaptive_loc_err: d.adaptive.loc_err,
      raster_loc_err: d.raster.loc_err,
      share_flag: d.adaptive.share_flag,
    })),
  );

  // Noise experiment (each spread × press noise × drift cell).
  const noise = byRegion((g) =>
    cond("noise", g, () => true).map(({ t, d }) => ({
      spread: t.spread_mult,
      noise: t.noise_mult,
      drift: t.drift,
      n: d.n,
      ratio: d.ratio,
      same_outcomes: d.same_outcomes,
      same_inclusions: d.same_inclusions,
      only_raster_mean: d.only_raster_mean,
      only_adaptive_mean: d.only_adaptive_mean,
      pockets_adaptive_missed: d.pockets_adaptive_missed,
      pockets_raster_missed: d.pockets_raster_missed,
      adaptive: { stiffer_hit: d.adaptive.stiffer_hit, softer_hit: d.adaptive.softer_hit, fa_per_run: d.adaptive.fa_per_run, any_fa: d.adaptive.any_fa, stiffer_fa_per_run: d.adaptive.stiffer_fa_per_run, softer_fa_per_run: d.adaptive.softer_fa_per_run, all_correct: d.adaptive.all_correct, loc_err: d.adaptive.loc_err },
      raster: { stiffer_hit: d.raster.stiffer_hit, softer_hit: d.raster.softer_hit, fa_per_run: d.raster.fa_per_run, any_fa: d.raster.any_fa, stiffer_fa_per_run: d.raster.stiffer_fa_per_run, softer_fa_per_run: d.raster.softer_fa_per_run, all_correct: d.raster.all_correct, loc_err: d.raster.loc_err },
    })),
  );

  const thresholds = byRegion((g) =>
    cond("thresholds", g, () => true).map(({ t, d }) => ({
      stiffer: t.stiffer_threshold,
      softer: t.softer_threshold,
      noise: t.noise_mult,
      n: d.n,
      ratio: d.ratio,
      same_outcomes: d.same_outcomes,
      same_inclusions: d.same_inclusions,
      adaptive: { stiffer_hit: d.adaptive.stiffer_hit, softer_hit: d.adaptive.softer_hit, fa_per_run: d.adaptive.fa_per_run, any_fa: d.adaptive.any_fa, stiffer_fa_per_run: d.adaptive.stiffer_fa_per_run, softer_fa_per_run: d.adaptive.softer_fa_per_run, stiffer_any_fa: d.adaptive.stiffer_any_fa, softer_any_fa: d.adaptive.softer_any_fa, all_correct: d.adaptive.all_correct, loc_err: d.adaptive.loc_err },
      raster: { stiffer_hit: d.raster.stiffer_hit, softer_hit: d.raster.softer_hit, fa_per_run: d.raster.fa_per_run, any_fa: d.raster.any_fa, stiffer_fa_per_run: d.raster.stiffer_fa_per_run, softer_fa_per_run: d.raster.softer_fa_per_run, stiffer_any_fa: d.raster.stiffer_any_fa, softer_any_fa: d.raster.softer_any_fa, all_correct: d.raster.all_correct, loc_err: d.raster.loc_err },
    })),
  );

  const strength = byRegion((g) =>
    cond("strength", g, () => true).map(({ t, d }) => ({
      hard_rel: t.hard_rel,
      soft_rel: t.soft_rel,
      noise: t.noise_mult,
      n: d.n,
      ratio: d.ratio,
      same_outcomes: d.same_outcomes,
      adaptive: { hard_hit: d.adaptive.hard_hit, soft_hit: d.adaptive.soft_hit, fa_per_run: d.adaptive.fa_per_run, stiffer_fa_per_run: d.adaptive.stiffer_fa_per_run, softer_fa_per_run: d.adaptive.softer_fa_per_run, all_correct: d.adaptive.all_correct, loc_err: d.adaptive.loc_err },
      raster: { hard_hit: d.raster.hard_hit, soft_hit: d.raster.soft_hit, fa_per_run: d.raster.fa_per_run, stiffer_fa_per_run: d.raster.stiffer_fa_per_run, softer_fa_per_run: d.raster.softer_fa_per_run, all_correct: d.raster.all_correct, loc_err: d.raster.loc_err },
    })),
  );

  const size = byRegion((g) =>
    cond("size", g, () => true).map(({ t, d }) => ({
      diameter: t.diameter_mm,
      coarse: t.coarse,
      noise: t.noise_mult,
      n: d.n,
      ratio: d.ratio,
      adaptive_presses: d.adaptive.presses.median,
      same_outcomes: d.same_outcomes,
      adaptive: { stiffer_hit: d.adaptive.stiffer_hit, softer_hit: d.adaptive.softer_hit, fa_per_run: d.adaptive.fa_per_run, stiffer_fa_per_run: d.adaptive.stiffer_fa_per_run, softer_fa_per_run: d.adaptive.softer_fa_per_run, all_correct: d.adaptive.all_correct, loc_err: d.adaptive.loc_err },
      raster: { stiffer_hit: d.raster.stiffer_hit, softer_hit: d.raster.softer_hit, fa_per_run: d.raster.fa_per_run, stiffer_fa_per_run: d.raster.stiffer_fa_per_run, softer_fa_per_run: d.raster.softer_fa_per_run, all_correct: d.raster.all_correct, loc_err: d.raster.loc_err },
    })),
  );

  // Threshold settings at which every target pocket was hit in both modes, and (at noise 1×) the
  // settings at which every run was all correct, per mode.
  const thresholdSummary = byRegion((g) => {
    const rows = thresholds[g];
    const hitAll = (m: { stiffer_hit: Prop; softer_hit: Prop }) => (m.stiffer_hit.n === 0 || m.stiffer_hit.rate === 1) && (m.softer_hit.n === 0 || m.softer_hit.rate === 1);
    const doc = rows.filter((d) => d.noise === 1);
    return {
      settings: rows.length,
      all_hit_both_modes: rows.filter((d) => hitAll(d.adaptive) && hitAll(d.raster)).length,
      doc_noise_settings: doc.length,
      doc_noise_all_hit_both_modes: doc.filter((d) => hitAll(d.adaptive) && hitAll(d.raster)).length,
      doc_noise_adaptive_all_correct_settings: doc.filter((d) => d.adaptive.all_correct.rate === 1).length,
      doc_noise_raster_all_correct_settings: doc.filter((d) => d.raster.all_correct.rate === 1).length,
    };
  });

  // Subtle lumps: hit rate per lump kind and true contents ratio, one factor at a time.
  // Review round 1: this used to pool a hard level over the two soft levels (and a soft level over
  // the three hard levels). Those cells reuse seeds 1–30, and a hard pocket's outcome is the same
  // under either soft level on every wall, so the pool counted each scoring two (three) times and
  // the Wilson interval was too narrow. Now each lump is read at the baseline level of the other
  // kind (STRENGTH_BASE): n = pockets on 30 distinct walls. The hits at each level of the other
  // kind are listed beside it (`hits_by_other_level`) to show how little it matters.
  // Two hard pockets share a wall, so the wall-level count (`walls_all_hit`) is given too.
  const subtleKinds = [
    { kind: "hard", own: "hard_rel", levels: [3, 2, 1.5], other: "soft_rel", otherLevels: [0.5, 0.7] },
    { kind: "soft", own: "soft_rel", levels: [0.5, 0.7], other: "hard_rel", otherLevels: [3, 2, 1.5] },
  ] as const;
  const subtle = byRegion((g) => {
    const obs = where(ex("strength"), (t) => t.region === g);
    const out = [];
    for (const noiseM of [1, 2])
      for (const { kind, own, levels, other, otherLevels } of subtleKinds)
        for (const lv of levels) {
          const cellAt = (otherLv: number) => obs.filter((x) => x.t.noise_mult === noiseM && x.t[own] === lv && x.t[other] === otherLv);
          const cell = cellAt(STRENGTH_BASE[other]);
          const of = (x: Obs, mode: "adaptive" | "raster") => (mode === "adaptive" ? x.pa : x.ps).filter((p) => p.truth === kind);
          const isHit = (p: PocketRow) => p.outcome === "hit";
          // Paired on the same pocket of the same wall: adaptive against raster.
          let adaptiveOnlyMiss = 0;
          let rasterOnlyMiss = 0;
          for (const x of cell) {
            const rasterHit = new Map(of(x, "raster").map((p) => [p.pocket, isHit(p)]));
            for (const p of of(x, "adaptive")) {
              const rh = rasterHit.get(p.pocket);
              if (rh === undefined || rh === isHit(p)) continue;
              if (rh) adaptiveOnlyMiss++;
              else rasterOnlyMiss++;
            }
          }
          // Wall-level sign test (review round 2): two hard pockets share a wall, so the pockets
          // above are not all independent. Here the unit is the wall: was adaptive worse (fewer of
          // this wall's lumps hit) or raster worse?
          const hitsOn = (x: Obs, mode: "adaptive" | "raster") => of(x, mode).filter(isHit).length;
          const wallsAdaptiveWorse = cell.filter((x) => hitsOn(x, "adaptive") < hitsOn(x, "raster")).length;
          const wallsRasterWorse = cell.filter((x) => hitsOn(x, "raster") < hitsOn(x, "adaptive")).length;
          const paired = {
            adaptive_only_miss: adaptiveOnlyMiss,
            raster_only_miss: rasterOnlyMiss,
            mcnemar_exact_p: mcnemarExact(adaptiveOnlyMiss, rasterOnlyMiss),
            walls_adaptive_worse: wallsAdaptiveWorse,
            walls_raster_worse: wallsRasterWorse,
            walls_sign_p: mcnemarExact(wallsAdaptiveWorse, wallsRasterWorse),
          };
          // Mechanism of a miss. Adaptive: did any fine-pass press land inside the pocket
          // (pockets.csv `fine_in_pocket`)? None = no coarse cell on the lump was flagged, so it was
          // never refined: a coarse-pass miss. Some = it was refined and the fine readings still
          // did not make a finding of the right class within 15 mm. (Whether the pocket centre was
          // pressed does not tell these apart: pocket 4's centre is itself a default coarse point.)
          const missBy = (mode: "adaptive" | "raster") => {
            const all = cell.flatMap((x) => of(x, mode));
            const misses = all.filter((p) => !isHit(p));
            const tallyBy = (v: PocketRow[]) => Object.fromEntries([...group(v, (p) => p.pocket)].toSorted((a, b) => a[0] - b[0]).map(([id, w]) => [`p${id}`, w.length]));
            return {
              misses: misses.length,
              never_refined: mode === "adaptive" ? misses.filter((p) => p.fine_in_pocket === 0).length : null,
              refined: mode === "adaptive" ? misses.filter((p) => (p.fine_in_pocket ?? 0) > 0).length : null,
              by_pocket: tallyBy(misses),
              scored_by_pocket: tallyBy(all),
            };
          };
          const centre = cell.flatMap((x) => of(x, "raster")).filter((p) => p.centre_rel !== null).map((p) => p.centre_rel!);
          for (const mode of ["adaptive", "raster"] as const) {
            const pk = cell.flatMap((x) => of(x, mode));
            const wallsAllHit = cell.filter((x) => of(x, mode).every(isHit)).length;
            out.push({
              kind,
              target_rel: lv,
              noise: noiseM,
              mode,
              other_kind_level: STRENGTH_BASE[other],
              walls: cell.length,
              pockets_per_wall: cell.length ? pk.length / cell.length : 0,
              hit: wilson(pk.filter(isHit).length, pk.length),
              walls_all_hit: wilson(wallsAllHit, cell.length),
              walls_with_miss: cell.length - wallsAllHit,
              hits_by_other_level: otherLevels.map((ol) => {
                const p2 = cellAt(ol).flatMap((x) => of(x, mode));
                return { other_level: ol, k: p2.filter(isHit).length, n: p2.length };
              }),
              centre_rel_median: summary(centre).median,
              paired,
              miss_detail: missBy(mode),
            });
          }
        }
    return out;
  });

  // The weak-lump question over the whole strength experiment (review round 2). One cell of 30
  // walls cannot settle whether adaptive misses threshold-level lumps more often than raster; the
  // experiment has 12 such cells (3 regions × 2 noise levels × the weakest hard and soft lump) and
  // they all come from the same 30 walls. So:
  //   - `cells`: the direction in each cell (descriptive);
  //   - `discordant_*`: discordant pockets summed over cells (a tally: regions are nested scans of
  //     the same walls, so no p-value is put on the sum);
  //   - `walls`: the test with independent units. For each of the 30 walls, the misses of the
  //     weakest lumps are summed over every region and noise level per mode, and the wall is
  //     scored "adaptive worse", "raster worse" or "tied". Exact sign test on the 30 walls.
  //   - `by_region_noise`: the same wall-level test within one region and noise level (hard 1.5×
  //     and soft 0.7× lumps together, each from its own cell).
  const WEAKEST = { hard: 1.5, soft: 0.7 } as const;
  const subtleOverall = (() => {
    const st = ex("strength");
    /** The cell in which a weakest lump of this kind is read: the other kind at its baseline. */
    const weakCell = (t: TaskRow, kind: "hard" | "soft") =>
      kind === "hard" ? t.hard_rel === WEAKEST.hard && t.soft_rel === STRENGTH_BASE.soft_rel : t.soft_rel === WEAKEST.soft && t.hard_rel === STRENGTH_BASE.hard_rel;
    const missesOf = (o: Obs, kind: "hard" | "soft", mode: "adaptive" | "raster") => (mode === "adaptive" ? o.pa : o.ps).filter((p) => p.truth === kind && p.outcome !== "hit").length;
    const wallTest = (obs: Obs[]) => {
      const perWall = new Map<number, { a: number; r: number }>();
      for (const o of obs)
        for (const kind of ["hard", "soft"] as const) {
          if (!weakCell(o.t, kind)) continue;
          const w = perWall.get(o.t.seed) ?? { a: 0, r: 0 };
          w.a += missesOf(o, kind, "adaptive");
          w.r += missesOf(o, kind, "raster");
          perWall.set(o.t.seed, w);
        }
      const v = [...perWall.values()];
      const aw = v.filter((w) => w.a > w.r).length;
      const rw = v.filter((w) => w.r > w.a).length;
      return { walls: v.length, adaptive_worse: aw, raster_worse: rw, tied: v.length - aw - rw, sign_p: mcnemarExact(aw, rw), adaptive_misses: sum(v, (w) => w.a), raster_misses: sum(v, (w) => w.r) };
    };
    const cells = REGION_ORDER.flatMap((g) =>
      [1, 2].flatMap((noiseM) =>
        (["hard", "soft"] as const).map((kind) => {
          const d = subtle[g].find((x) => x.kind === kind && x.target_rel === WEAKEST[kind] && x.noise === noiseM && x.mode === "adaptive")!;
          return { region: g, noise: noiseM, kind, target_rel: WEAKEST[kind], ...d.paired };
        }),
      ),
    );
    const allOnce = pocketsOnce(st);
    return {
      weakest: WEAKEST,
      cells,
      cells_total: cells.length,
      cells_adaptive_worse: cells.filter((c) => c.adaptive_only_miss > c.raster_only_miss).length,
      cells_raster_worse: cells.filter((c) => c.raster_only_miss > c.adaptive_only_miss).length,
      cells_tied: cells.filter((c) => c.raster_only_miss === c.adaptive_only_miss).length,
      cells_p_below_05: cells.filter((c) => c.mcnemar_exact_p !== null && c.mcnemar_exact_p < 0.05).length,
      cells_p_min: Math.min(...cells.map((c) => c.mcnemar_exact_p ?? 1)),
      /** Discordant pockets of the weakest lumps, summed over the 12 cells. */
      discordant_weakest: { adaptive_only_miss: sum(cells, (c) => c.adaptive_only_miss), raster_only_miss: sum(cells, (c) => c.raster_only_miss) },
      /** Every lump of the strength experiment (all levels), each counted once: the A8 column. */
      discordant_all_levels_once: { adaptive_only_miss: allOnce.adaptive_missed, raster_only_miss: allOnce.raster_missed, compared: allOnce.compared },
      walls: wallTest(st),
      by_region_noise: REGION_ORDER.flatMap((g) => [1, 2].map((noiseM) => ({ region: g, noise: noiseM, ...wallTest(st.filter((o) => o.t.region === g && o.t.noise_mult === noiseM)) }))),
      by_region: byRegion((g) => wallTest(st.filter((o) => o.t.region === g))),
      /** Mechanism, weakest lumps, all 12 cells: adaptive misses by whether the lump was ever refined; raster misses by pocket. */
      mechanism: (() => {
        const rows = REGION_ORDER.flatMap((g) => subtle[g].filter((x) => x.target_rel === WEAKEST[x.kind]));
        const ad = rows.filter((x) => x.mode === "adaptive");
        const ra = rows.filter((x) => x.mode === "raster");
        const byPocket = (v: typeof rows, kind: "hard" | "soft", field: "by_pocket" | "scored_by_pocket") => {
          const out: Record<string, number> = { p1: 0, p4: 0 };
          for (const x of v) if (x.kind === kind) for (const [k, n] of Object.entries(x.miss_detail[field])) out[k] = (out[k] ?? 0) + n;
          return out;
        };
        return {
          adaptive_misses: sum(ad, (x) => x.miss_detail.misses),
          adaptive_never_refined: sum(ad, (x) => x.miss_detail.never_refined ?? 0),
          adaptive_refined: sum(ad, (x) => x.miss_detail.refined ?? 0),
          raster_misses: sum(ra, (x) => x.miss_detail.misses),
          raster_hard_misses_by_pocket: byPocket(ra, "hard", "by_pocket"),
          adaptive_hard_misses_by_pocket: byPocket(ad, "hard", "by_pocket"),
          /** Scorings of each hard pocket over the six weakest-hard cells (pocket 4 is outside the demo sector). */
          hard_scorings_by_pocket: byPocket(ra, "hard", "scored_by_pocket"),
          raster_soft_misses: sum(ra.filter((x) => x.kind === "soft"), (x) => x.miss_detail.misses),
          /** The strength experiment ran with drift on only. */
          drift_settings: [...new Set(st.map((o) => o.t.drift))],
        };
      })(),
    };
  })();

  // What the simulated press reads vs the true contents ratio (core observation O1): the press at each pocket centre,
  // raster runs (every centre is pressed), strength experiment, 100 mm section, noise 1×, the other
  // kind at its baseline level (so each press is counted once: 2 hard pockets or 1 soft × 30 walls).
  const contrast = subtleKinds.flatMap(({ kind, own, levels, other }) =>
    levels.map((lv) => {
      const v = ex("strength")
        .filter((o) => o.t.region === "section" && o.t.noise_mult === 1 && o.t[own] === lv && o.t[other] === STRENGTH_BASE[other])
        .flatMap((o) => o.ps)
        .filter((p) => p.truth === kind && p.centre_rel !== null)
        .map((p) => p.centre_rel!);
      return { truth: kind, target_rel: lv, centre_rel: summary(v) };
    }),
  );

  // Contents (named phantoms) and all combinations: detection by pocket truth.
  const contentsNamed = byRegion((g) =>
    cond("contents_named", g, () => true).map(({ t, d }) => ({
      condition: t.condition,
      n: d.n,
      ratio: d.ratio,
      adaptive_presses: d.adaptive.presses,
      same_outcomes: d.same_outcomes,
      adaptive_all_correct: d.adaptive.all_correct,
      raster_all_correct: d.raster.all_correct,
      share_flag: d.adaptive.share_flag,
    })),
  );

  // ---- Q2: pooled agreement ------------------------------------------------------------------
  // Pools are tallies (k, n, share), not estimates: conditions share seeds and simulations, so the
  // observations are not independent and no interval is given (review round 1).
  const asTally = (p: Prop) => tally(p.k, p.n);
  const agreementPools = Object.fromEntries(
    ["baseline", "contents_all", "contents_named", "noise", "thresholds", "planner", "strength", "size", "demo", "alignment"].map((e) => [
      e,
      byRegion((g) => {
        const v = where(ex(e), (t) => t.region === g);
        const d = describe(v, false);
        return {
          n: d.n,
          walls: new Set(v.map((o) => o.t.seed)).size,
          conditions: new Set(v.map((o) => o.t.condition)).size,
          same_outcomes: asTally(d.same_outcomes),
          same_inclusions: asTally(d.same_inclusions),
          only_raster_mean: d.only_raster_mean,
          only_adaptive_mean: d.only_adaptive_mean,
          differ_only_raster_extra: asTally(d.differ_only_raster_extra),
          pockets_adaptive_missed: d.pockets_adaptive_missed,
          pockets_raster_missed: d.pockets_raster_missed,
          pockets_other_diff: d.pockets_other_diff,
          pockets_once: pocketsOnce(v),
        };
      }),
    ]),
  );
  // Everything except the repeated reproduce rows, deduplicated by (adaptive sim, raster sim).
  const seen = new Set<string>();
  const distinct = all.filter((o) => {
    if (o.t.experiment === "reproduce") return false;
    const k = `${o.a.sim_id}|${o.s.sim_id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const distinctDesc = describe(distinct, false);
  const agreementAll = {
    n: distinct.length,
    /** How far from independent the pool is: distinct simulations and walls behind the pairs. */
    distinct_adaptive_sims: new Set(distinct.map((o) => o.a.sim_id)).size,
    distinct_raster_sims: new Set(distinct.map((o) => o.s.sim_id)).size,
    walls: new Set(distinct.map((o) => o.t.seed)).size,
    same_outcomes: asTally(distinctDesc.same_outcomes),
    same_inclusions: asTally(distinctDesc.same_inclusions),
    differ_only_raster_extra: asTally(distinctDesc.differ_only_raster_extra),
    pockets_adaptive_missed: distinctDesc.pockets_adaptive_missed,
    pockets_raster_missed: distinctDesc.pockets_raster_missed,
    pockets_other_diff: distinctDesc.pockets_other_diff,
    pockets_compared: sum(distinct, (o) => o.pa.length),
    /** The same pocket counts with each strength-experiment lump counted once (see `countedOnce`). */
    pockets_once: pocketsOnce(distinct),
    only_raster_total: sum(distinct, (o) => o.p.only_raster),
    only_adaptive_total: sum(distinct, (o) => o.p.only_adaptive),
  };
  // Same, without the finer coarse grid, whose result is distorted by core finding F11.
  const distinctNoFiner = distinct.filter((o) => o.t.coarse !== "finer");
  const dnf = describe(distinctNoFiner, false);
  const agreementNoFiner = {
    n: distinctNoFiner.length,
    same_outcomes: asTally(dnf.same_outcomes),
    same_inclusions: asTally(dnf.same_inclusions),
    pockets_adaptive_missed: dnf.pockets_adaptive_missed,
    pockets_raster_missed: dnf.pockets_raster_missed,
    pockets_other_diff: dnf.pockets_other_diff,
  };
  // At documented noise (spread 1×, press noise 1×, drift on), default planner and grid: where do
  // the modes still disagree?
  const asBuiltLumps = (t: TaskRow) => t.hard_rel === 3 && t.soft_rel === 0.5 && t.diameter_mm === 20;
  /** Pocket centres at their planned positions (everything outside the alignment experiment's shifted cells). */
  const planned = (t: TaskRow) => t.shift_x_mm === 0 && t.shift_theta_deg === 0;
  /** Pockets adaptive missed and raster hit in a subset, with where they came from. */
  const missesWhere = (obs: Obs[], f: (t: TaskRow) => boolean) => {
    const v = obs.filter((o) => f(o.t));
    const rows = v.map((o) => ({ o, d: pocketDiffs(o) }));
    const sources = [...group(rows.filter((x) => x.d.adaptiveMissed > 0), (x) => `${x.o.t.experiment}|${x.o.t.region}|${x.o.t.contents}|${x.o.t.margin}`)].map(([k, xs]) => {
      const [experiment, region, contents, margin] = k.split("|");
      return { experiment, region, contents, margin: Number(margin), tasks: xs.length, adaptive_missed: sum(xs, (x) => x.d.adaptiveMissed) };
    });
    return {
      n: v.length,
      /** The pairs are variants (thresholds, planner, region) of far fewer walls: distinct phantom seeds. */
      walls: new Set(v.map((o) => o.t.seed)).size,
      region_walls: new Set(v.map((o) => `${o.t.region}|${o.t.seed}`)).size,
      by_experiment: Object.fromEntries([...group(v, (o) => o.t.experiment)].map(([e, xs]) => [e, xs.length])),
      pockets_compared: sum(v, (o) => o.pa.length),
      adaptive_missed: sum(rows, (x) => x.d.adaptiveMissed),
      raster_missed: sum(rows, (x) => x.d.rasterMissed),
      sources,
    };
  };
  const atDocNoise = distinct.filter((o) => o.t.spread_mult === 1 && o.t.noise_mult === 1 && o.t.coarse !== "finer");
  const adn = describe(atDocNoise, false);
  const agreementDocNoise = {
    n: atDocNoise.length,
    same_outcomes: asTally(adn.same_outcomes),
    same_inclusions: asTally(adn.same_inclusions),
    pockets_adaptive_missed: adn.pockets_adaptive_missed,
    pockets_raster_missed: adn.pockets_raster_missed,
    pockets_once: pocketsOnce(atDocNoise),
    by_experiment: Object.fromEntries(
      [...group(atDocNoise, (o) => o.t.experiment)].map(([e, v]) => [
        e,
        {
          n: v.length,
          same_outcomes: tally(v.filter((o) => o.p.same_outcomes).length, v.length).rate,
          adaptive_missed: sum(v.map((o) => pocketDiffs(o)), (d) => d.adaptiveMissed),
          raster_missed: sum(v.map((o) => pocketDiffs(o)), (d) => d.rasterMissed),
          once: pocketsOnce(v),
        },
      ]),
    ),
    /** Same, split by phantom: the as-built lumps (Ø20, hard 3×, soft 0.5×) in the as-built
     *  contents, and the as-built lumps in any other contents (where F1 can strike). */
    as_built: missesWhere(atDocNoise, (t) => asBuiltLumps(t) && planned(t) && t.contents === study.baseline.contents),
    as_built_lumps_other_contents: missesWhere(atDocNoise, (t) => asBuiltLumps(t) && planned(t) && t.contents !== study.baseline.contents),
    /** The as-built phantom moved against the scan lattice (alignment experiment), by coarse grid. */
    as_built_shifted: {
      default: missesWhere(atDocNoise, (t) => asBuiltLumps(t) && !planned(t) && t.coarse === "default"),
      coarser: missesWhere(atDocNoise, (t) => asBuiltLumps(t) && !planned(t) && t.coarse === "coarser"),
    },
  };

  // Drift (−1 % per 100 presses, linear in the press index, never re-referenced) acts over the
  // whole scan, so it penalises the longer raster scan: scan length under drift is confounded with
  // mode. `drift_model` gives the size of the term at the end of each baseline scan; `drift_effect`
  // pairs the drift-on and drift-off cells of the noise experiment on the same 30 walls.
  const driftPer100 = study.baseline.documented_estimates.driftPer100 as number;
  const driftModel = {
    per_100_presses: driftPer100,
    by_region: byRegion((g) => {
      const a = baseline[g].adaptive.presses.median!;
      const s = baseline[g].raster.presses.median!;
      return { adaptive_presses: a, raster_presses: s, adaptive_end: (Math.abs(driftPer100) * a) / 100, raster_end: (Math.abs(driftPer100) * s) / 100 };
    }),
  };
  const driftEffect = byRegion((g) => {
    const obs = where(ex("noise"), (t) => t.region === g && t.noise_mult === 1);
    return [1, 2, 3].map((spread) => {
      const cellOf = (drift: boolean) => new Map(obs.filter((o) => o.t.spread_mult === spread && o.t.drift === drift).map((o) => [o.t.seed, o]));
      const on = cellOf(true);
      const off = cellOf(false);
      const seeds = [...on.keys()].filter((k) => off.has(k)).toSorted((a, b) => a - b);
      const diff = (_name: string, f: (o: Obs) => number) => bootstrap(seeds.map((k) => f(on.get(k)!) - f(off.get(k)!)));
      return {
        spread,
        noise: 1,
        walls: seeds.length,
        raster_softer_fa_on_minus_off: diff("raster-softer-fa", (o) => o.s.soft_fa),
        raster_fa_on_minus_off: diff("raster-fa", (o) => fa(o.s)),
        adaptive_fa_on_minus_off: diff("adaptive-fa", (o) => fa(o.a)),
      };
    });
  });

  // ---- Alignment: where the pockets sit against the scan lattice (review round 2) -------------
  // Every other experiment keeps the five pocket centres at their planned positions. Here they
  // are shifted rigidly. One row per region × diameter × coarse grid × offset (30 walls each, the
  // same 30 seeds at every offset, so only per-offset counts get an interval; counts over offsets
  // are tallies).
  const regionsOf = study.baseline.regions as Record<Region, { x0: number; x1: number; th0: number; th1: number }>;
  const LUMP_IDS = POCKETS.filter((p) => study.baseline.contents[p.id - 1] !== "N").map((p) => p.id);
  /** Surface distance from a shifted lump centre to the nearest coarse press of a grid in a region. */
  const nearestCoarse = (g: Region, coarse: TaskRow["coarse"], id: number, sx: number, sth: number) => {
    const pk = POCKETS.find((p) => p.id === id)!;
    // The coarse presses core's planner issues for this region and grid.
    return Math.min(...gridPoints(regionsOf[g], COARSE[coarse], "coarse").map((c) => surfaceDistance(c.x, c.theta, pk.x + sx, pk.theta + sth)));
  };
  /**
   * Planned positions: how far each planned lump sits from the nearest coarse press, per region
   * and grid, and the pocket-effect weight the model gives a press at that distance for Ø20 and
   * Ø10 (phantom.ts pocketWeight: 1 across the whole diameter, fading to 0 over 5 mm past the edge).
   */
  const plannedGeometry = byRegion((g) =>
    Object.fromEntries(
      (["default", "coarser"] as const).map((c) => [
        c,
        LUMP_IDS.filter((id) => inRegion(POCKETS.find((p) => p.id === id)!.x, POCKETS.find((p) => p.id === id)!.theta, regionsOf[g])).map((id) => {
          const mm = nearestCoarse(g, c, id, 0, 0);
          return { pocket: id, nearest_coarse_mm: mm, weight_d20: pocketWeight(mm, 20), weight_d10: pocketWeight(mm, 10) };
        }),
      ]),
    ) as Record<"default" | "coarser", { pocket: number; nearest_coarse_mm: number; weight_d20: number; weight_d10: number }[]>,
  );
  /** The size experiment's Ø10 lumps on the coarser grid, hard and soft apart, noise 1×. */
  const size10Coarser = byRegion((g) => {
    const obs = where(ex("size"), (t) => t.region === g && t.diameter_mm === 10 && t.coarse === "coarser" && t.noise_mult === 1);
    const pk = obs.flatMap((o) => o.pa);
    return { walls: obs.length, hard_hit: wilson(hitsOf(pk, ["hard"]).k, hitsOf(pk, ["hard"]).n), soft_hit: wilson(hitsOf(pk, ["soft"]).k, hitsOf(pk, ["soft"]).n) };
  });
  const alignGroups = [
    { diameter: 20, coarse: "default" },
    { diameter: 20, coarse: "coarser" },
    { diameter: 10, coarse: "default" },
  ] as const;
  const alignmentOf = (g: Region) =>
      alignGroups.map(({ diameter, coarse }) => {
        const cs = cond("alignment", g, (t) => t.diameter_mm === diameter && t.coarse === coarse);
        const rows = cs.map(({ t, d }) => {
          const obs = where(ex("alignment"), (u) => u.region === g && u.condition === t.condition);
          const lumps = LUMP_IDS.map((id) => {
            const pa = obs.flatMap((o) => o.pa).filter((p) => p.pocket === id);
            const ps = obs.flatMap((o) => o.ps).filter((p) => p.pocket === id);
            return {
              pocket: id,
              truth: pa[0]?.truth ?? null,
              nearest_coarse_mm: nearestCoarse(g, coarse, id, t.shift_x_mm, t.shift_theta_deg),
              adaptive_hit: wilson(pa.filter((p) => p.outcome === "hit").length, pa.length),
              raster_hit: wilson(ps.filter((p) => p.outcome === "hit").length, ps.length),
            };
          });
          return {
            shift_x_mm: t.shift_x_mm,
            shift_theta_deg: t.shift_theta_deg,
            /** Lump centres on the fine lattice (5 mm × 5°) or half a cell off it. */
            on_fine_lattice: Number.isInteger(t.shift_x_mm / 5) && Number.isInteger(t.shift_theta_deg / 5),
            n: d.n,
            ratio: d.ratio,
            adaptive_presses: d.adaptive.presses,
            adaptive_all_correct: d.adaptive.all_correct,
            raster_all_correct: d.raster.all_correct,
            same_outcomes: d.same_outcomes,
            adaptive_stiffer_hit: d.adaptive.stiffer_hit,
            adaptive_softer_hit: d.adaptive.softer_hit,
            raster_stiffer_hit: d.raster.stiffer_hit,
            raster_softer_hit: d.raster.softer_hit,
            adaptive_fa_per_run: d.adaptive.fa_per_run,
            adaptive_loc_err: d.adaptive.loc_err,
            raster_loc_err: d.raster.loc_err,
            lump_to_coarse_max_mm: Math.max(...lumps.map((l) => l.nearest_coarse_mm)),
            lumps,
          };
        });
        const plannedRow = rows.find((r) => r.shift_x_mm === 0 && r.shift_theta_deg === 0)!;
        const medians = rows.map((r) => r.ratio.median!);
        const allLumps = rows.flatMap((r) => r.lumps);
        const hitAll = allLumps.filter((l) => l.adaptive_hit.rate === 1);
        const missedAny = allLumps.filter((l) => l.adaptive_hit.rate! < 1);
        const onFine = rows.filter((r) => r.on_fine_lattice);
        const offFine = rows.filter((r) => !r.on_fine_lattice);
        const locMed = (v: typeof rows, mode: "adaptive_loc_err" | "raster_loc_err") => (v.length ? Math.max(...v.map((r) => r[mode].median ?? 0)) : null);
        return {
          diameter,
          coarse,
          walls_per_offset: plannedRow.n,
          offsets: rows.length,
          offsets_on_fine_lattice: onFine.length,
          /** Offsets at which every one of the 30 adaptive runs had every pocket right and no false alarm. */
          offsets_adaptive_all_correct: rows.filter((r) => r.adaptive_all_correct.rate === 1).length,
          offsets_adaptive_missed_a_lump: rows.filter((r) => r.lumps.some((l) => l.adaptive_hit.rate! < 1)).length,
          /** Offsets at which adaptive had every run wrong. */
          offsets_adaptive_none_correct: rows.filter((r) => r.adaptive_all_correct.rate === 0).length,
          offsets_raster_all_correct: rows.filter((r) => r.raster_all_correct.rate === 1).length,
          offsets_same_outcomes_all: rows.filter((r) => r.same_outcomes.rate === 1).length,
          /** Counts over offsets: the same 30 walls at every offset, so tallies with no interval. */
          adaptive_runs_all_correct: tally(sum(rows, (r) => r.adaptive_all_correct.k), sum(rows, (r) => r.n)),
          raster_runs_all_correct: tally(sum(rows, (r) => r.raster_all_correct.k), sum(rows, (r) => r.n)),
          adaptive_lumps_hit: tally(sum(allLumps, (l) => l.adaptive_hit.k), sum(allLumps, (l) => l.adaptive_hit.n)),
          raster_lumps_hit: tally(sum(allLumps, (l) => l.raster_hit.k), sum(allLumps, (l) => l.raster_hit.n)),
          worst_adaptive_all_correct: rows.toSorted((a, b) => a.adaptive_all_correct.rate! - b.adaptive_all_correct.rate!)[0].adaptive_all_correct,
          /** Median ratio per offset: the planned position, and the range over offsets. */
          ratio_planned: plannedRow.ratio.median,
          ratio_median_min: Math.min(...medians),
          ratio_median_max: Math.max(...medians),
          adaptive_presses_min: Math.min(...rows.map((r) => r.adaptive_presses.median!)),
          adaptive_presses_max: Math.max(...rows.map((r) => r.adaptive_presses.median!)),
          /** Largest per-offset median location error, by whether the lump centres are on the fine lattice. */
          adaptive_loc_err_median_max_on_lattice: locMed(onFine, "adaptive_loc_err"),
          adaptive_loc_err_median_max_off_lattice: locMed(offFine, "adaptive_loc_err"),
          raster_loc_err_median_max_off_lattice: locMed(offFine, "raster_loc_err"),
          /** Geometry: how far a lump centre sat from the nearest coarse press. */
          planned_lump_to_coarse_max_mm: plannedRow.lump_to_coarse_max_mm,
          lump_to_coarse_max_mm: Math.max(...allLumps.map((l) => l.nearest_coarse_mm)),
          /** Largest distance at which a lump was still hit in every run, and the smallest at which one was missed. */
          hit_in_every_run_up_to_mm: hitAll.length ? Math.max(...hitAll.map((l) => l.nearest_coarse_mm)) : null,
          missed_from_mm: missedAny.length ? Math.min(...missedAny.map((l) => l.nearest_coarse_mm)) : null,
          rows,
        };
      });
  const alignment = { full: alignmentOf("full"), section: alignmentOf("section") };
  /** Half the diagonal of a coarse cell on the wall: the furthest a point can be from a coarse press. */
  const coarseHalfDiagonal = Object.fromEntries(
    (["default", "coarser"] as const).map((c) => [c, surfaceDistance(0, 0, COARSE[c].dx / 2, COARSE[c].dth / 2)]),
  ) as Record<"default" | "coarser", number>;

  // ---- Q3: location error, baseline --------------------------------------------------------
  const locBaseline = byRegion((g) => ({ adaptive: baseline[g].adaptive.loc_err, raster: baseline[g].raster.loc_err }));

  // ---- Q5: demo sector options --------------------------------------------------------------
  const demo = cond("demo", "demo", () => true).map(({ t, d }) => ({
    sector: t.condition.replace(/^sector=/, "").replace(/,margin=\d$/, ""),
    contents: t.contents,
    margin: t.margin,
    n: d.n,
    adaptive_presses: d.adaptive.presses,
    adaptive_minutes: d.adaptive.minutes,
    raster_presses: d.raster.presses.median,
    raster_minutes: d.raster.minutes.median,
    ratio: d.ratio,
    adaptive_all_correct: d.adaptive.all_correct,
    raster_all_correct: d.raster.all_correct,
    same_outcomes: d.same_outcomes,
    adaptive_loc_err: d.adaptive.loc_err,
    adaptive_fa_per_run: d.adaptive.fa_per_run,
    adaptive_hard_hit: d.adaptive.hard_hit,
    adaptive_soft_hit: d.adaptive.soft_hit,
    share_flag: d.adaptive.share_flag,
    abnormal_share_max: d.adaptive.abnormal_share_max,
  }));

  // ---- Q6: headline ---------------------------------------------------------------------------
  const headline = byRegion((g) => ({
    baseline_ratio: baseline[g].ratio,
    baseline_ratio_mean_ci: baseline[g].ratio_mean_ci,
    baseline_time_ratio: baseline[g].time_ratio,
    baseline_same_outcomes: baseline[g].same_outcomes,
    baseline_same_inclusions: baseline[g].same_inclusions,
    contents_all_ratio: contentsAllDesc[g].ratio,
    contents_all_time_ratio: contentsAllDesc[g].time_ratio,
    contents_all_same_outcomes: contentsAllDesc[g].same_outcomes,
    contents_all_same_inclusions: contentsAllDesc[g].same_inclusions,
    reproduce_ratio: (() => {
      const c = study.reproduce.find((x: { region: string }) => x.region === g).study;
      return c.presses_raster / c.presses_adaptive;
    })(),
  }));

  const A = {
    title: "Palpation Mapper: analysis of the simulated validation study (task 02b, node B3)",
    simulation_only: study.simulation_only,
    source: "docs/study/data/{tasks,runs,pairs,pockets}.csv and study.json (B2). Written by `npm run study:report -w @pm/core`.",
    methods: {
      proportion_interval: "95 % Wilson score interval, only on counts of independent walls (or pockets on distinct walls)",
      pooled_counts: "k, n and share with no interval: pools over conditions that reuse seeds or simulations describe this design and are not estimates",
      paired_test: "exact McNemar (sign) test on discordant pockets, two-sided, Binomial(b + c, 1/2)",
      rounding: "values are stored at full precision and rounded once, where printed",
      mean_interval: `95 % percentile bootstrap of the mean, B = ${BOOTSTRAP_B} resamples, seeded from the data (FNV-1a of the sorted values) through d3-random randomLcg, so the same numbers always get the same interval; the limits carry Monte Carlo error of about one step of a 30-run mean (1/30)`,
      bootstrap_resamples: BOOTSTRAP_B,
      interval_rounding: "printed interval limits are rounded outward: the lower limit down, the upper limit up",
      spread: "p05–p95 are the 5th and 95th percentiles of the runs (spread, not an interval for the median)",
      units: "ratio = raster presses ÷ adaptive presses on the same wall and seed; loc err in mm (surface distance); FA = false alarm",
    },
    /** SHA-256 of each CSV as this analysis read it; `load` stops if one differs from study.json. */
    data_checksums: checksums,
    data_checksums_match_study_json: true,
    /** Phantom geometry from ui/core (pocket centres; diameters as built), for text that names positions. */
    baseline_regions: study.baseline.regions,
    constants: {
      pockets: POCKETS.map((p) => ({ id: p.id, x_mm: p.x, theta_deg: p.theta, diameter_mm: p.diameter })),
      /** Assumed true contents ratios (ui/core/src/phantom.ts CONTENT_REL, "est."). */
      content_rel: { ...CONTENT_REL },
      documented_estimates: study.baseline.documented_estimates,
      model_literals: MODEL_LITERALS,
    },
    counts,
    reproduce: study.reproduce,
    q1: { baseline, contents_all: contentsAllDesc, by_lumps: byLumps, presses_per_lump: pressesPerLump, presses_per_kind: kindEffect, planner, noise, size, strength, contents_named: contentsNamed },
    q2: { all: agreementAll, without_finer_grid: agreementNoFiner, documented_noise: agreementDocNoise, by_experiment: agreementPools, drift_model: driftModel, drift_effect: driftEffect, alignment, coarse_half_diagonal_mm: coarseHalfDiagonal, planned_geometry: plannedGeometry, size10_coarser: size10Coarser },
    q3: { thresholds, threshold_summary: thresholdSummary, noise, strength, subtle, subtle_overall: subtleOverall, size, contrast, location_error_baseline: locBaseline },
    q5: { demo, baseline_demo: baseline.demo },
    q6: { headline },
    f1: { contents_all: f1, by_experiment: shareFlagByExperiment },
  };
  return { A, conditions: conditions.map(({ t, d }) => flatRow(t, d)) };
}
export type Analysis = ReturnType<typeof analyze>["A"];
