// Task 02b B3: render docs/study/REPORT.md from study/report-template.txt and analysis.json.
// SIMULATION ONLY. Every number in the report is a placeholder filled from analysis.json, so it
// traces to docs/study/data/ by construction. A missing or null value is an error, not a blank.
//
// Placeholders:
//   {{path|fmt}}   a value. path: dot segments; a segment may select from an array with
//                  [key=value,key2=value2] or [index]. fmt:
//                    raw      strings, integers and short decimals only (a long decimal is an
//                             error: say how to round it)
//                    f0–f3    fixed decimals; n1–n3 up to that many, trailing zeros dropped
//                    x1, x2   fixed decimals + ×; pct0, pct1 a share as percent
//                    int      thousands separators; kn a proportion or tally as "k/n"
//                    ci       an interval as "lo–hi": percent (1 dp) for a Wilson proportion,
//                             up to 3 dp for a bootstrap interval; ci0–ci3 fix the decimals.
//                             Limits are rounded OUTWARD (lower limit down, upper limit up), so
//                             a printed interval is never narrower than the computed one.
//                             A tally or pooled count (no interval) or a degenerate bootstrap
//                             interval (all observations equal, or n = 1) is an error: it is
//                             not a 95 % CI.
//                    p        a p-value with its relation sign, written after "p ": "= 0.11",
//                             "= 0.008" (3 decimals below 0.01), "< 0.001"
//   {{fig:name}}   the figure's PNG with a link to its SVG.
//   {{table:name}} a generated table (see TABLES).
//
// Every value arrives unrounded from analysis.json and is rounded here, once (review round 1).
import { relative } from "node:path";
import type { Figure } from "./figures";

type J = unknown;

export function lookup(root: J, path: string): J {
  let cur: J = root;
  const segs = path.match(/[^.[\]]+(\[[^\]]*\])?/g) ?? [];
  for (const seg of segs) {
    const m = seg.match(/^([^[]+)(?:\[([^\]]*)\])?$/);
    if (!m) throw new Error(`bad path segment ${seg} in ${path}`);
    const [, key, sel] = m;
    cur = (cur as Record<string, J>)?.[key];
    if (sel !== undefined) {
      if (!Array.isArray(cur)) throw new Error(`${path}: ${key} is not an array`);
      if (/^\d+$/.test(sel)) cur = cur[Number(sel)];
      else {
        const conds = sel.split(",").map((c) => c.split("="));
        const hits = cur.filter((row) => conds.every(([k, v]) => String((row as Record<string, J>)[k]) === v));
        if (hits.length !== 1) throw new Error(`${path}: selector [${sel}] matched ${hits.length} rows`);
        cur = hits[0];
      }
    }
    if (cur === undefined) throw new Error(`${path}: no value at ${seg}`);
  }
  return cur;
}

const isProp = (v: J): v is { k: number; n: number; rate: number; lo: number; hi: number } =>
  typeof v === "object" && v !== null && "k" in v && "n" in v && "rate" in v;

/** Up to d decimals with trailing zeros dropped: the one rounding a value gets. */
export const trim = (x: number, d = 3): string => String(+x.toFixed(d) || 0);

/**
 * Interval limits are rounded outward (review round 2): rounding to the nearest value moved some
 * limits inward (0/30: upper limit 11.35 % printed "≤ 11 %"; 30/30: lower limit 88.65 % printed
 * "89 %"). The 1e-9 guards against float fuzz such as 0.2 × 1000 = 200.00000000000003.
 */
export const floorTo = (x: number, d: number): number => Math.floor(x * 10 ** d + 1e-9) / 10 ** d || 0;
export const ceilTo = (x: number, d: number): number => Math.ceil(x * 10 ** d - 1e-9) / 10 ** d || 0;
/** A p-value with its relation sign, to follow "p ": "= 0.11", "= 0.008", "< 0.001" (never "= 0.00"). */
export const pval = (p: number): string => (p < 0.001 ? "< 0.001" : p < 0.01 ? `= ${p.toFixed(3)}` : `= ${p.toFixed(2)}`);

export function fmt(v: J, f: string, path: string): string {
  if (v === null || v === undefined) throw new Error(`${path}: null value`);
  const num = (x: J) => {
    if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`${path}: not a number (${JSON.stringify(x)})`);
    return x;
  };
  if (f === "p") return pval(num(v));
  const m = f.match(/^(f|n|x|pct|ci)(\d)?$/);
  switch (m?.[1] ?? f) {
    case "raw":
      if (typeof v === "number" && String(v).length > trim(v).length) throw new Error(`${path}: ${v} needs a format (raw would print every digit)`);
      return String(v);
    case "f":
      return num(v).toFixed(Number(m![2]));
    case "n":
      return trim(num(v), Number(m![2]));
    case "x":
      return `${num(v).toFixed(Number(m![2]))}×`;
    case "pct":
      return `${(num(v) * 100).toFixed(Number(m![2]))} %`;
    case "int":
      return num(v).toLocaleString("en-US");
    case "kn":
      if (!isProp(v)) throw new Error(`${path}: kn needs a proportion`);
      return `${v.k.toLocaleString("en-US")}/${v.n.toLocaleString("en-US")}`;
    case "ci": {
      const o = v as { lo?: number | null; hi?: number | null; degenerate?: boolean };
      if (o.lo === null || o.hi === null || o.lo === undefined || o.hi === undefined) throw new Error(`${path}: no interval (a tally or an empty sample)`);
      if (o.degenerate) throw new Error(`${path}: degenerate bootstrap interval (all observations equal or n = 1); do not print it as a CI`);
      if (isProp(v)) return `${floorTo(o.lo * 100, 1).toFixed(1)}–${ceilTo(o.hi * 100, 1).toFixed(1)} %`;
      const d = m![2];
      return d === undefined ? `${floorTo(o.lo, 3)}–${ceilTo(o.hi, 3)}` : `${floorTo(o.lo, Number(d)).toFixed(Number(d))}–${ceilTo(o.hi, Number(d)).toFixed(Number(d))}`;
    }
    default:
      throw new Error(`${path}: unknown format ${f}`);
  }
}

// ---- generated tables -------------------------------------------------------------------------
type Prop = { k: number; n: number; rate: number | null; lo: number | null; hi: number | null };
type Tally = { k: number; n: number; rate: number | null };
type Boot = { est: number | null; lo: number | null; hi: number | null; n: number; degenerate: boolean };
/**
 * A proportion of independent walls or pockets: k/n with its 95 % Wilson interval, limits rounded
 * outward. A pooled count (lo = hi = null: conditions that share walls) prints k/n and its share
 * with the words "no interval".
 */
const P = (p: Prop) =>
  p.n === 0
    ? "–"
    : p.lo === null || p.hi === null
      ? `${p.k.toLocaleString("en-US")}/${p.n.toLocaleString("en-US")} (${(p.rate! * 100).toFixed(1)} %; pooled, no interval)`
      : `${p.k}/${p.n} (${floorTo(p.lo * 100, 0)}–${ceilTo(p.hi * 100, 0)} %)`;
/** A pooled count: k/n and its share, no interval. */
const T = (t: Tally) => (t.n === 0 ? "–" : `${t.k.toLocaleString("en-US")}/${t.n.toLocaleString("en-US")} (${(t.rate! * 100).toFixed(1)} %)`);
const p0 = (p: Tally) => (p.n === 0 ? "–" : `${Math.round(p.rate! * 100)} %`);
const md = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
/**
 * A bootstrap mean as "est (lo–hi)". When every observation is equal (or there is one) the
 * percentile bootstrap has nothing to resample, so no interval is printed.
 */
const CI = (c: Boot, d?: number) => {
  if (c.est === null) return "–";
  const f = (x: number) => (d === undefined ? trim(x) : x.toFixed(d));
  const lim = (x: number, up: boolean) => {
    const r = (up ? ceilTo : floorTo)(x, d ?? 3);
    return d === undefined ? String(r) : r.toFixed(d);
  };
  if (c.n === 1) return `${f(c.est)} (n = 1, no interval)`;
  if (c.degenerate) return `${f(c.est)} (all ${c.n} equal, no interval)`;
  if (c.lo === null || c.hi === null) return `${f(c.est)} (pooled, no interval)`;
  return `${f(c.est)} (${lim(c.lo, false)}–${lim(c.hi, true)})`;
};
/**
 * Mean false alarms per run. Where no run had one, "0 (0–0)" would wrongly read as a bound at
 * zero: print instead how many runs had any (0/n) and the 95 % Wilson upper bound on that share.
 */
const faCell = (c: Boot, any: Prop) => (c.degenerate && c.est === 0 ? `0 (0/${any.n} runs; ≤ ${ceilTo(any.hi! * 100, 0)} %)` : CI(c));
const num1 = (x: number) => trim(x, 1);
const RN: Record<string, string> = { full: "Full tube", section: "100 mm section", demo: "Demo sector" };
const FA_NOTE = "mean per run with 95 % bootstrap interval; where no run had one: runs with any (0/n) and the 95 % Wilson upper bound on that share";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;

const TABLES: Record<string, (a: A) => string> = {
  baseline: (a) =>
    md(
      ["Region", "Walls", "Adaptive presses (median, range)", "Raster presses", "Adaptive min", "Raster min", "Press ratio median (5th–95th pct)", "Mean ratio, 95 % CI", "Time ratio median", "Same outcomes", "Same findings"],
      ["full", "section", "demo"].map((g) => {
        const b = a.q1.baseline[g];
        return [
          RN[g],
          b.n,
          `${num1(b.adaptive.presses.median)} (${b.adaptive.presses.min}–${b.adaptive.presses.max})`,
          num1(b.raster.presses.median),
          b.adaptive.minutes.median.toFixed(2),
          b.raster.minutes.median.toFixed(2),
          `${b.ratio.median.toFixed(2)}× (${b.ratio.p05.toFixed(2)}–${b.ratio.p95.toFixed(2)})`,
          CI(b.ratio_mean_ci, 3),
          `${b.time_ratio.median.toFixed(2)}×`,
          P(b.same_outcomes),
          P(b.same_inclusions),
        ];
      }),
    ),
  lumps: (a) =>
    md(
      ["Region", "Non-normal pockets", "Runs (combinations; distinct walls)", "Adaptive presses (mean)", "Ratio median (5th–95th pct; min–max)", "Mean ratio, 95 % CI", "Same outcomes", "Adaptive all correct", "Walls on which every combination had the same outcomes / was all correct", "Runs with abnormal share > 45 % (F1)"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q1.by_lumps[g].map((d: A) => [
          RN[g],
          d.lumps,
          `${d.n} (${d.combinations}; ${d.walls})`,
          d.adaptive_presses_mean.toFixed(1),
          d.n === 1 ? `${d.ratio.median.toFixed(2)}× (one wall)` : `${d.ratio.median.toFixed(2)}× (${d.ratio.p05.toFixed(2)}–${d.ratio.p95.toFixed(2)}; ${d.ratio.min.toFixed(2)}–${d.ratio.max.toFixed(2)})`,
          CI(d.ratio_mean_ci, 3),
          d.n === 1 ? `${d.same_outcomes.k}/1` : P(d.same_outcomes),
          d.n === 1 ? `${d.all_correct_adaptive.k}/1` : P(d.all_correct_adaptive),
          d.independent ? "each run is its own wall" : `${P(d.walls_all_same_outcomes)} / ${P(d.walls_all_correct_adaptive)}`,
          d.share_flag_adaptive,
        ]),
      ),
    ),
  planner: (a) =>
    md(
      ["Region", "Noise", "Coarse grid", "Margin", "Adaptive presses", "Ratio (median)", "Adaptive all correct", "Same outcomes", "Adaptive loc. err. median / 95th pct (mm)", "Abnormal share > 45 %"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q1.planner[g].map((d: A) => [
          RN[g],
          `${d.noise}×`,
          d.coarse,
          d.margin,
          num1(d.adaptive_presses.median),
          `${d.ratio.median.toFixed(2)}×`,
          P(d.adaptive_all_correct),
          p0(d.same_outcomes),
          d.adaptive_loc_err.n ? `${d.adaptive_loc_err.median.toFixed(2)} / ${d.adaptive_loc_err.p95.toFixed(2)}` : "–",
          `${d.share_flag}/${d.n}`,
        ]),
      ),
    ),
  noise: (a) =>
    md(
      ["Region", "Spread", "Press noise", "Drift", "Ratio median (min)", "Same outcomes", "Same findings", "Extra raster findings / run", "Extra adaptive findings / run", "Pockets adaptive missed, raster hit", "Stiffer hit (A / R)", "Softer hit (A / R)", "Stiffer FA / run (A / R)", "Softer FA / run (A / R)", "Adaptive all correct", "Raster all correct"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q1.noise[g].map((d: A) => [
          RN[g],
          `${d.spread}×`,
          `${d.noise}×`,
          d.drift ? "on" : "off",
          `${d.ratio.median.toFixed(2)}× (${d.ratio.min.toFixed(2)})`,
          P(d.same_outcomes),
          P(d.same_inclusions),
          trim(d.only_raster_mean),
          trim(d.only_adaptive_mean),
          d.pockets_adaptive_missed,
          `${p0(d.adaptive.stiffer_hit)} / ${p0(d.raster.stiffer_hit)}`,
          `${p0(d.adaptive.softer_hit)} / ${p0(d.raster.softer_hit)}`,
          `${trim(d.adaptive.stiffer_fa_per_run.est)} / ${trim(d.raster.stiffer_fa_per_run.est)}`,
          `${trim(d.adaptive.softer_fa_per_run.est)} / ${trim(d.raster.softer_fa_per_run.est)}`,
          p0(d.adaptive.all_correct),
          p0(d.raster.all_correct),
        ]),
      ),
    ),
  // Drift on against drift off on the same 30 walls (noise experiment, press noise 1×).
  drift: (a) =>
    md(
      ["Region", "Wall spread", "Drift", "Same outcomes", "Identical findings", "Extra raster findings / run", "Raster FA / run", "Adaptive FA / run", "Raster softer FA, drift on − off (paired, 95 % CI)"],
      ["full", "section"].flatMap((g) =>
        [2, 3].flatMap((spread) =>
          [true, false].map((drift) => {
            const d = a.q1.noise[g].find((x: A) => x.spread === spread && x.noise === 1 && x.drift === drift);
            const e = a.q2.drift_effect[g].find((x: A) => x.spread === spread);
            return [
              RN[g],
              `${spread}×`,
              drift ? "on" : "off",
              P(d.same_outcomes),
              P(d.same_inclusions),
              d.only_raster_mean.toFixed(2),
              faCell(d.raster.fa_per_run, d.raster.any_fa),
              faCell(d.adaptive.fa_per_run, d.adaptive.any_fa),
              drift ? CI(e.raster_softer_fa_on_minus_off) : "(row above)",
            ];
          }),
        ),
      ),
    ),
  // False alarms by class at the default thresholds, 100 mm section (Q3).
  fa_default: (a) =>
    md(
      ["Noise (spread and press noise)", "Stiffer FA, adaptive", "Stiffer FA, raster", "Softer FA, adaptive", "Softer FA, raster", "Adaptive runs all correct", "Raster runs all correct"],
      [1, 2, 3].map((noise) => {
        const d = a.q3.thresholds.section.find((x: A) => x.stiffer === 1.5 && x.softer === 0.7 && x.noise === noise);
        return [
          `${noise}×`,
          faCell(d.adaptive.stiffer_fa_per_run, d.adaptive.stiffer_any_fa),
          faCell(d.raster.stiffer_fa_per_run, d.raster.stiffer_any_fa),
          faCell(d.adaptive.softer_fa_per_run, d.adaptive.softer_any_fa),
          faCell(d.raster.softer_fa_per_run, d.raster.softer_any_fa),
          P(d.adaptive.all_correct),
          P(d.raster.all_correct),
        ];
      }),
    ),
  thresholds: (a) =>
    md(
      ["Region", "Noise", "Stiffer ≥", "Softer ≤", "Stiffer hit (A / R)", "Softer hit (A / R)", "Stiffer FA / run, adaptive", "Stiffer FA / run, raster", "Softer FA / run, adaptive", "Softer FA / run, raster", "Any FA, all classes (A / R)", "All correct (A / R)", "Same outcomes"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q3.thresholds[g].map((d: A) => [
          RN[g],
          `${d.noise}×`,
          d.stiffer,
          d.softer,
          `${p0(d.adaptive.stiffer_hit)} / ${p0(d.raster.stiffer_hit)}`,
          `${p0(d.adaptive.softer_hit)} / ${p0(d.raster.softer_hit)}`,
          faCell(d.adaptive.stiffer_fa_per_run, d.adaptive.stiffer_any_fa),
          faCell(d.raster.stiffer_fa_per_run, d.raster.stiffer_any_fa),
          faCell(d.adaptive.softer_fa_per_run, d.adaptive.softer_any_fa),
          faCell(d.raster.softer_fa_per_run, d.raster.softer_any_fa),
          `${p0(d.adaptive.any_fa)} / ${p0(d.raster.any_fa)}`,
          `${p0(d.adaptive.all_correct)} / ${p0(d.raster.all_correct)}`,
          p0(d.same_outcomes),
        ]),
      ),
    ),
  subtle: (a) =>
    md(
      ["Region", "Noise", "Pocket", "True ratio", "Other kind at", "Reads at centre (raster, median)", "Walls (pockets)", "Adaptive hit, pockets", "Raster hit, pockets", "Walls with a miss (A / R)", "Discordant pockets: only A missed / only R missed (exact p)", "Walls where A was worse / R was worse (exact sign p)", "Adaptive misses: lump never refined / refined", "Hits at each level of the other kind, A; R"],
      ["full", "section", "demo"].flatMap((g) => {
        const rows = a.q3.subtle[g];
        const keys = [...new Set(rows.map((d: A) => `${d.noise}|${d.kind}|${d.target_rel}`))] as string[];
        return keys.map((k) => {
          const [n, kind, rel] = k.split("|");
          const ad = rows.find((d: A) => `${d.noise}|${d.kind}|${d.target_rel}` === k && d.mode === "adaptive");
          const ra = rows.find((d: A) => `${d.noise}|${d.kind}|${d.target_rel}` === k && d.mode === "raster");
          const lv = (d: A) => d.hits_by_other_level.map((h: A) => `${h.k}/${h.n} at ${h.other_level}×`).join(", ");
          const pr = ad.paired;
          return [
            RN[g],
            `${n}×`,
            kind,
            `${Number(rel).toFixed(1)}×`,
            `${ad.other_kind_level}×`,
            ra.centre_rel_median === null ? "–" : `${ra.centre_rel_median.toFixed(2)}×`,
            `${ad.walls} (${ad.hit.n})`,
            P(ad.hit),
            P(ra.hit),
            `${ad.walls_with_miss} / ${ra.walls_with_miss}`,
            `${pr.adaptive_only_miss} / ${pr.raster_only_miss}${pr.mcnemar_exact_p === null ? "" : ` (p ${pval(pr.mcnemar_exact_p)})`}`,
            `${pr.walls_adaptive_worse} / ${pr.walls_raster_worse}${pr.walls_sign_p === null ? "" : ` (p ${pval(pr.walls_sign_p)})`}`,
            `${ad.miss_detail.never_refined} / ${ad.miss_detail.refined}`,
            `${lv(ad)}; ${lv(ra)}`,
          ];
        });
      }),
    ),
  size: (a) =>
    md(
      ["Region", "Noise", "Coarse grid", "Pocket Ø (mm)", "Adaptive presses", "Ratio", "Stiffer hit (A / R)", "Softer hit (A / R)", "Adaptive all correct", "Same outcomes"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q1.size[g].map((d: A) => [
          RN[g],
          `${d.noise}×`,
          d.coarse,
          d.diameter,
          num1(d.adaptive_presses),
          `${d.ratio.median.toFixed(2)}×`,
          `${p0(d.adaptive.stiffer_hit)} / ${p0(d.raster.stiffer_hit)}`,
          `${p0(d.adaptive.softer_hit)} / ${p0(d.raster.softer_hit)}`,
          P(d.adaptive.all_correct),
          p0(d.same_outcomes),
        ]),
      ),
    ),
  demo: (a) =>
    md(
      ["Sector contents", "Margin", "Adaptive presses", "Adaptive min", "Raster presses / min", "Ratio", "Adaptive all correct", "Same outcomes", "Abnormal share (max)", "Loc. err. median (mm)"],
      a.q5.demo.map((d: A) => [
        d.sector,
        d.margin,
        d.adaptive_presses.min === d.adaptive_presses.max ? num1(d.adaptive_presses.median) : `${num1(d.adaptive_presses.median)} (${d.adaptive_presses.min}–${d.adaptive_presses.max})`,
        d.adaptive_minutes.median.toFixed(2),
        `${num1(d.raster_presses)} / ${d.raster_minutes.toFixed(2)}`,
        `${d.ratio.median.toFixed(2)}×`,
        P(d.adaptive_all_correct),
        P(d.same_outcomes),
        d.abnormal_share_max.toFixed(3),
        d.adaptive_loc_err.n ? d.adaptive_loc_err.median.toFixed(2) : "–",
      ]),
    ),
  named: (a) =>
    md(
      ["Region", "Phantom", "Adaptive presses (median)", "Ratio", "Adaptive all correct", "Raster all correct", "Same outcomes", "Abnormal share > 45 %"],
      ["full", "section", "demo"].flatMap((g) =>
        a.q1.contents_named[g].map((d: A) => [RN[g], d.condition, num1(d.adaptive_presses.median), `${d.ratio.median.toFixed(2)}×`, P(d.adaptive_all_correct), P(d.raster_all_correct), p0(d.same_outcomes), `${d.share_flag}/${d.n}`]),
      ),
    ),
  agreement: (a) =>
    md(
      ["Experiment", "Region", "Tasks", "Conditions", "Distinct walls", "Same outcomes", "Same findings", "Extra raster findings / run", "Extra adaptive findings / run", "Pockets adaptive missed, raster hit", "Pockets raster missed, adaptive hit", "The same two counts, each strength lump counted once"],
      Object.entries(a.q2.by_experiment).flatMap(([e, regs]: [string, A]) =>
        ["full", "section", "demo"].map((g) => {
          const d = regs[g];
          return d.n
            ? [e, RN[g], d.n, d.conditions, d.walls, T(d.same_outcomes), T(d.same_inclusions), trim(d.only_raster_mean), trim(d.only_adaptive_mean), d.pockets_adaptive_missed, d.pockets_raster_missed, e === "strength" ? `${d.pockets_once.adaptive_missed} / ${d.pockets_once.raster_missed}` : "same"]
            : null;
        }).filter(Boolean) as (string | number)[][],
      ),
    ),
  // The weakest lumps (hard 1.5×, soft 0.7×) by wall: the test with independent units.
  subtle_walls: (a) => {
    const o = a.q3.subtle_overall;
    const row = (label: string, noise: string, w: A) => [label, noise, w.walls, `${w.adaptive_misses} / ${w.raster_misses}`, w.adaptive_worse, w.raster_worse, w.tied, w.sign_p === null ? "–" : pval(w.sign_p).replace("= ", "")];
    return md(
      ["Region", "Noise", "Walls", "Weakest lumps missed (A / R)", "Walls where adaptive was worse", "Walls where raster was worse", "Tied", "Exact sign test p"],
      [
        ...o.by_region_noise.map((w: A) => row(RN[w.region], `${w.noise}×`, w)),
        ...["full", "section", "demo"].map((g) => row(RN[g], "1× and 2× together", o.by_region[g])),
        row("All three regions (nested scans of the same walls)", "1× and 2× together", o.walls),
      ],
    );
  },
  // Pockets shifted against the scan lattice: one row per region × diameter × coarse grid.
  alignment: (a) =>
    md(
      ["Region", "Pocket Ø (mm)", "Coarse grid", "Offsets (on the fine lattice)", "Offsets where all 30 adaptive runs were correct", "Offsets where adaptive missed a lump", "Offsets where no adaptive run was correct", "Raster: offsets all correct", "Lumps hit over all offsets, adaptive", "Lumps hit over all offsets, raster", "Ratio at the planned position", "Ratio, range of per-offset medians", "Lump centre to nearest coarse press: planned / largest (mm)", "Hit in every run up to / missed from (mm)", "Largest median loc. err.: on lattice / off lattice (mm)"],
      ["full", "section"].flatMap((g) =>
        a.q2.alignment[g].map((d: A) => [
          RN[g],
          d.diameter,
          d.coarse,
          `${d.offsets} (${d.offsets_on_fine_lattice})`,
          `${d.offsets_adaptive_all_correct}/${d.offsets}`,
          `${d.offsets_adaptive_missed_a_lump}/${d.offsets}`,
          `${d.offsets_adaptive_none_correct}/${d.offsets}`,
          `${d.offsets_raster_all_correct}/${d.offsets}`,
          T(d.adaptive_lumps_hit),
          T(d.raster_lumps_hit),
          `${d.ratio_planned.toFixed(2)}×`,
          `${d.ratio_median_min.toFixed(2)}–${d.ratio_median_max.toFixed(2)}×`,
          `${d.planned_lump_to_coarse_max_mm.toFixed(1)} / ${d.lump_to_coarse_max_mm.toFixed(1)}`,
          `${d.hit_in_every_run_up_to_mm.toFixed(1)} / ${d.missed_from_mm === null ? "never missed" : d.missed_from_mm.toFixed(1)}`,
          `${d.adaptive_loc_err_median_max_on_lattice.toFixed(2)} / ${d.adaptive_loc_err_median_max_off_lattice.toFixed(2)}`,
        ]),
      ),
    ),
  // The offsets at which adaptive missed a lump, lump by lump.
  alignment_misses: (a) =>
    md(
      ["Region", "Coarse grid", "Pocket Ø (mm)", "Shift x (mm), θ (°)", "Pocket", "Centre to nearest coarse press (mm)", "Adaptive hit", "Raster hit", "Adaptive runs all correct", "Raster runs all correct", "Ratio (median)"],
      ["full", "section"].flatMap((g) =>
        a.q2.alignment[g].flatMap((d: A) =>
          d.rows
            .filter((r: A) => r.lumps.some((l: A) => l.adaptive_hit.rate < 1))
            .flatMap((r: A) =>
              r.lumps
                .filter((l: A) => l.adaptive_hit.rate < 1)
                .map((l: A) => [RN[g], d.coarse, d.diameter, `${r.shift_x_mm}, ${r.shift_theta_deg}`, `${l.pocket} (${l.truth})`, l.nearest_coarse_mm.toFixed(1), P(l.adaptive_hit), P(l.raster_hit), P(r.adaptive_all_correct), P(r.raster_all_correct), `${r.ratio.median.toFixed(2)}×`]),
            ),
        ),
      ),
    ),
  contrast: (a) =>
    md(
      ["Pocket", "True contents ratio", "Press at centre reads (median, 5th–95th pct)", "Presses (pockets × 30 walls)"],
      a.q3.contrast.map((d: A) => [d.truth, `${d.target_rel}×`, `${d.centre_rel.median.toFixed(2)}× (${d.centre_rel.p05.toFixed(2)}–${d.centre_rel.p95.toFixed(2)})`, d.centre_rel.n]),
    ),
  loc: (a) =>
    md(
      ["Region", "Mode", "Hits", "Median (mm)", "95th pct (mm)", "Max (mm)"],
      ["full", "section", "demo"].flatMap((g) =>
        (["adaptive", "raster"] as const).map((m) => {
          const l = a.q3.location_error_baseline[g][m];
          return [RN[g], m, l.n, l.median.toFixed(2), l.p95.toFixed(2), l.max.toFixed(2)];
        }),
      ),
    ),
};

const TABLE_CAPTIONS: Record<string, string> = {
  baseline: "documented settings and planned contents (HSNHN), 200 walls per region; where all walls give the same ratio no interval is shown",
  lumps:
    "adaptive advantage by number of non-normal pockets, all pocket combinations; a stratum with one wall has no interval. Full tube and section: one wall per combination, so runs are independent walls. Demo sector: every combination is run on the same 30 walls, so its rows are pooled counts with no interval, and the independent evidence is the 30 walls (second-to-last column, Wilson interval on walls)",
  planner: "refine margin × coarse grid × noise, planned contents, 30 walls each",
  noise: "wall spread × press noise × drift, planned contents, 30 walls each; hits as a share of target pockets, FA = mean false alarms per run by class (95 % bootstrap intervals in conditions.csv)",
  drift: `the assumed drift term on against off, on the same 30 walls per row (noise experiment, press noise 1×, thresholds 1.5 / 0.7, margin 1); FA = false alarms of both classes, ${FA_NOTE}; the last column pairs the two drift settings wall by wall`,
  fa_default: `false alarms by class and all-correct runs at the default thresholds, 100 mm section, 30 walls per mode per row; ${FA_NOTE}. A stiffer (softer) false alarm is a "stiffer than normal" ("softer than normal") finding left unmatched after each hard (soft or empty) pocket takes its nearest finding of that class within 15 mm`,
  thresholds: `detection and false alarms by threshold pair and noise, planned contents, 30 walls per mode each; hits as a share of target pockets; FA: ${FA_NOTE}`,
  subtle:
    "hit rate by inclusion strength, each lump read with the other kind at its baseline level (hard with soft 0.5×, soft with hard 3×), 30 distinct walls per row, drift on; Wilson intervals on pockets (two hard pockets share a wall on the tube, so the wall counts and a wall-level sign test are given too); a miss counted as never refined had no fine-pass press inside the pocket, so the coarse pass never flagged the lump; the last column lists the hits at every level of the other kind on the same 30 walls, to show that level hardly matters (these are repeats, not extra data)",
  size: "pocket diameter × coarse grid × noise, 30 walls each",
  demo: "demo sector options, 30 walls each",
  named: "named phantoms, 30 walls each",
  agreement:
    "adaptive vs raster agreement tallied by experiment and region. These are counts over the conditions of this design, which reuse the same walls (see the distinct-walls column), so they carry no interval and are not estimates of a rate; per-condition intervals are in conditions.csv",
  subtle_walls:
    "the weakest lumps of the strength experiment (hard 1.5× with soft at 0.5×, soft 0.7× with hard at 3×) scored by wall: per wall, the misses of those lumps are added up for each mode, and the wall counts as adaptive worse, raster worse or tied; exact two-sided sign test. The same 30 walls appear in every row, so the rows are not independent of each other; the last row adds every region and noise level up within each wall and is one test on 30 independent walls",
  alignment:
    "all five pocket centres shifted rigidly against the scan lattice (alignment experiment), planned contents, documented noise, thresholds 1.5 / 0.7, margin 1, 30 walls per offset. The same 30 walls are used at every offset, so counts over offsets carry no interval; per-offset intervals are in conditions.csv. Ø10 was run on the default grid only",
  alignment_misses: "the offsets at which adaptive missed a lump, by pocket; hits with 95 % Wilson intervals on the 30 walls of that offset",
  contrast: "what the simulated press at a pocket centre reads against the true contents ratio (raster, 100 mm section, noise 1×, other kind at its baseline level)",
  loc: "location error of hits at baseline",
};

export function renderReport(template: string, A: J, figs: Figure[], reportDir?: string): { text: string; placeholders: number } {
  let count = 0;
  const text = template.replace(/\{\{([^}]+)\}\}/g, (_, body: string) => {
    count++;
    const s = body.trim();
    if (s.startsWith("fig:")) {
      const name = s.slice(4);
      const f = figs.find((x) => x.name === name);
      if (!f) throw new Error(`unknown figure ${name}`);
      const rel = (p: string) => (reportDir ? relative(reportDir, p) : `figures/${p.split("/").pop()}`);
      return `![${f.alt} (simulation)](${rel(f.pngPath)})\n\n*${f.title}. SVG: [${name}.svg](${rel(f.svgPath)}). ${f.source}*`;
    }
    if (s.startsWith("table:")) {
      const name = s.slice(6);
      const t = TABLES[name];
      if (!t) throw new Error(`unknown table ${s}`);
      return `*Table (simulation): ${TABLE_CAPTIONS[name]}. Source: \`docs/study/data/analysis/analysis.json\`.*\n\n${t(A)}`;
    }
    const [path, f = "raw"] = s.split("|").map((x) => x.trim());
    return fmt(lookup(A, path), f, path);
  });
  return { text, placeholders: count };
}
