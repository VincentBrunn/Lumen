// Task 02b B3: the analysis helpers behind docs/study/REPORT.md (intervals, lookup, rendering).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_PHANTOM, makeRng, phantomWith, pocketTarget, simulatePress, trueRelStiffness } from "../src/index";
import { MODEL_LITERALS, load } from "../study/analyze";
import { ceilTo, floorTo, lookup, fmt, pval, renderReport, trim } from "../study/report";
import { BOOTSTRAP_B, bootstrap, mcnemarExact, tally, wilson } from "../study/stats";

describe("wilson", () => {
  it("matches published 95 % Wilson intervals", () => {
    // 0/30, 30/30 and 15/30: standard values (e.g. Newcombe 1998, method 3), to 4 decimals.
    // The helper returns full precision (review round 1: rounding belongs to the printing step).
    const near = (k: number, n: number, rate: number, lo: number, hi: number) => {
      const w = wilson(k, n);
      expect(w.rate!).toBeCloseTo(rate, 12);
      expect(Math.abs(w.lo! - lo)).toBeLessThan(5e-5);
      expect(Math.abs(w.hi! - hi)).toBeLessThan(5e-5);
    };
    near(0, 30, 0, 0, 0.1135);
    near(30, 30, 1, 0.8865, 1);
    near(15, 30, 0.5, 0.3315, 0.6685);
    expect(wilson(0, 0).rate).toBeNull();
  });
  it("is not rounded, so a printed bound is rounded once (100/120 lower bound prints 75.7, not 75.6)", () => {
    const lo = wilson(100, 120).lo!;
    expect(lo).toBeCloseTo(0.75655, 5);
    expect((lo * 100).toFixed(1)).toBe("75.7");
    expect((wilson(81, 90).hi! * 100).toFixed(1)).toBe("94.6");
  });
  it("the interval widens with the real sample: 50/60 is wider than the same share written as 100/120", () => {
    const once = wilson(50, 60);
    const doubled = wilson(100, 120);
    expect(once.rate).toBeCloseTo(doubled.rate!, 12);
    expect(once.hi! - once.lo!).toBeGreaterThan(doubled.hi! - doubled.lo!);
    expect((once.lo! * 100).toFixed(1)).toBe("72.0");
    expect((once.hi! * 100).toFixed(1)).toBe("90.7");
  });
});

describe("tally and the exact McNemar test", () => {
  it("a tally has a share and no interval", () => {
    expect(tally(3, 12)).toEqual({ k: 3, n: 12, rate: 0.25 });
    expect(Object.keys(tally(3, 12))).not.toContain("lo");
    expect(tally(0, 0).rate).toBeNull();
  });
  it("matches hand-computed two-sided binomial tails", () => {
    expect(mcnemarExact(8, 2)).toBeCloseTo((2 * (1 + 10 + 45)) / 1024, 9); // 0.109375
    expect(mcnemarExact(2, 8)).toBeCloseTo(0.109375, 9);
    expect(mcnemarExact(3, 0)).toBeCloseTo(0.25, 9);
    expect(mcnemarExact(16, 4)).toBeCloseTo((2 * (1 + 20 + 190 + 1140 + 4845)) / 2 ** 20, 9); // the doubled table: 0.0118
    expect(mcnemarExact(5, 5)).toBe(1);
    expect(mcnemarExact(0, 0)).toBeNull();
  });
});

describe("bootstrap", () => {
  const v = Array.from({ length: 40 }, (_, i) => (i * 37) % 11);
  it("is deterministic and brackets the mean", () => {
    const a = bootstrap(v);
    expect(bootstrap(v)).toEqual(a);
    expect(a.lo!).toBeLessThan(a.est!);
    expect(a.hi!).toBeGreaterThan(a.est!);
    expect(a.est).toBeCloseTo(v.reduce((s, x) => s + x, 0) / v.length, 12);
    expect(a).toMatchObject({ n: 40, degenerate: false, B: BOOTSTRAP_B });
    expect(BOOTSTRAP_B).toBe(10_000);
  });
  it("gives the same interval to the same numbers, whatever their order (review round 2)", () => {
    // One vector reported under two names used to get two intervals, because the seed came from
    // the estimate's name. The seed now comes from the sorted data.
    // Irrational values, so that two different random streams cannot land on the same limits by
    // chance (with small integer counts the resampled means sit on a lattice and often do).
    const w = Array.from({ length: 40 }, (_, i) => Math.sqrt(i + 1));
    const a = bootstrap(w);
    expect(bootstrap(w.toReversed())).toEqual(a);
    expect(bootstrap([...w.slice(7), ...w.slice(0, 7)])).toEqual(a);
    // Different data: a different stream, and limits that are not just the old ones shifted.
    const b = bootstrap(w.map((x) => x + 1));
    expect(b.lo! - 1).not.toBeCloseTo(a.lo!, 12);
  });
  it("is close to the normal-theory interval for a mean (30 counts, about 1.4 per run)", () => {
    // 30 counts with mean 43/30 and SD 1.36: mean ± 1.96 SD/√30 = 0.95 to 1.92. The percentile
    // bootstrap should land within a step or two of the mean (1/30) of that.
    const counts = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 5];
    const m = counts.reduce((s, x) => s + x, 0) / 30;
    const sd = Math.sqrt(counts.reduce((s, x) => s + (x - m) ** 2, 0) / 29);
    const b = bootstrap(counts);
    expect(Math.abs(b.lo! - (m - (1.96 * sd) / Math.sqrt(30)))).toBeLessThan(0.07);
    expect(Math.abs(b.hi! - (m + (1.96 * sd) / Math.sqrt(30)))).toBeLessThan(0.07);
    // More resamples move a limit by no more than about one step of the mean.
    const b2 = bootstrap(counts, 4000);
    expect(Math.abs(b2.lo! - b.lo!)).toBeLessThan(0.07);
    expect(Math.abs(b2.hi! - b.hi!)).toBeLessThan(0.07);
  });
  it("flags a constant sample and a single observation as degenerate: no interval to print", () => {
    expect(bootstrap([2, 2, 2, 2])).toMatchObject({ est: 2, lo: 2, hi: 2, n: 4, degenerate: true });
    expect(bootstrap([5.81])).toMatchObject({ est: 5.81, n: 1, degenerate: true });
    expect(bootstrap([0, 0, 1]).degenerate).toBe(false);
    expect(bootstrap([])).toMatchObject({ est: null, n: 0 });
  });
});

describe("report rendering", () => {
  const A = { q: { rows: [{ m: 0, v: 1.234 }, { m: 1, v: 2.5 }], p: { k: 3, n: 30, rate: 0.1, lo: 0.0346, hi: 0.2562 }, nil: null } };
  it("selects array rows by key and formats", () => {
    expect(lookup(A, "q.rows[m=1].v")).toBe(2.5);
    expect(fmt(lookup(A, "q.rows[m=0].v"), "x2", "p")).toBe("1.23×");
    expect(fmt(A.q.p, "kn", "p")).toBe("3/30");
    expect(fmt(A.q.p, "ci", "p")).toBe("3.4–25.7 %"); // limits rounded outward: 3.46 down, 25.62 up
    expect(fmt(0.913, "pct1", "p")).toBe("91.3 %");
  });
  it("rounds once, at print time", () => {
    // Review round 1: 2232/282 = 7.9149 was stored as 7.915 and printed "7.92".
    expect(fmt(2232 / 282, "x2", "p")).toBe("7.91×");
    expect(fmt(2232 / 490, "x2", "p")).toBe("4.56×");
    expect(fmt(2232 / 1203, "x2", "p")).toBe("1.86×");
    expect(trim(1.4333333)).toBe("1.433");
    expect(trim(0.1000000001)).toBe("0.1");
    expect(trim(-0.0001)).toBe("0");
    expect(fmt(1.4333333, "n3", "p")).toBe("1.433");
    expect(fmt(117, "raw", "p")).toBe("117");
    expect(fmt(0.4, "raw", "p")).toBe("0.4");
    expect(() => fmt(1.4333333333, "raw", "p")).toThrow(/needs a format/);
  });
  it("rounds interval limits outward: the lower limit down, the upper limit up (review round 2)", () => {
    expect(floorTo(0.8865, 2)).toBe(0.88);
    expect(ceilTo(0.1135, 2)).toBe(0.12);
    expect(floorTo(88.65, 0)).toBe(88);
    expect(ceilTo(11.35, 0)).toBe(12);
    // Exact values stay put, including ones that float arithmetic nudges (0.2 × 1000 = 200.00000000000003).
    expect(ceilTo(0.2, 3)).toBe(0.2);
    expect(floorTo(0.3, 1)).toBe(0.3);
    expect(ceilTo(1, 0)).toBe(1);
    expect(floorTo(-0.8667, 3)).toBe(-0.867); // a negative lower limit moves further from zero
    expect(ceilTo(-0.8667, 3)).toBe(-0.866);
    // Wilson 0/30 and 30/30: 0–11.35 % and 88.65–100 %.
    expect(fmt(wilson(0, 30), "ci", "p")).toBe("0.0–11.4 %");
    expect(fmt(wilson(30, 30), "ci", "p")).toBe("88.6–100.0 %");
    expect(fmt(wilson(810, 810), "ci", "p")).toBe("99.5–100.0 %");
  });
  it("prints a p-value with its relation sign and never as 0.00", () => {
    expect(pval(0.109375)).toBe("= 0.11");
    expect(pval(0.0078125)).toBe("= 0.008");
    expect(pval(0.00001)).toBe("< 0.001");
    expect(fmt(0.031, "p", "p")).toBe("= 0.03");
  });
  it("prints an interval only where there is one", () => {
    expect(fmt({ est: 1.4333, lo: 0.8667, hi: 1.8667, n: 30, degenerate: false }, "ci", "p")).toBe("0.866–1.867");
    expect(fmt({ est: 59.9, lo: 57.86, hi: 61.52, n: 30, degenerate: false }, "ci1", "p")).toBe("57.8–61.6");
    // A pooled count or mean (lo = hi = null) is not an interval either.
    expect(() => fmt({ k: 810, n: 810, rate: 1, lo: null, hi: null }, "ci", "p")).toThrow(/no interval/);
    expect(() => fmt({ est: 2.011, lo: null, hi: null, n: 810, degenerate: false }, "ci", "p")).toThrow(/no interval/);
    expect(() => fmt({ est: 0, lo: 0, hi: 0, n: 30, degenerate: true }, "ci", "p")).toThrow(/degenerate/);
    expect(() => fmt(tally(9, 10), "ci", "p")).toThrow(/no interval/);
    expect(fmt(tally(9, 10), "kn", "p")).toBe("9/10");
  });
  it("tables print no interval for an all-zero or single-wall cell", () => {
    const zero = { est: 0, lo: 0, hi: 0, n: 30, degenerate: true };
    const some = { est: 1.4333, lo: 0.8667, hi: 1.8667, n: 30, degenerate: false };
    const mode = (softer: typeof zero) => ({ stiffer_fa_per_run: zero, softer_fa_per_run: softer, stiffer_any_fa: wilson(0, 30), softer_any_fa: wilson(softer.est ? 20 : 0, 30), all_correct: wilson(30, 30) });
    const A2 = { q3: { thresholds: { section: [1, 2, 3].map((noise) => ({ stiffer: 1.5, softer: 0.7, noise, adaptive: mode(zero), raster: mode(some) })) } } };
    const { text } = renderReport("{{table:fa_default}}", A2, []);
    expect(text).toContain("0 (0/30 runs; ≤ 12 %)"); // Wilson upper limit 11.35 %, rounded up
    expect(text).toContain("1.433 (0.866–1.867)");
    expect(text).toContain("30/30 (88–100 %)"); // Wilson lower limit 88.65 %, rounded down
    expect(text).not.toContain("(0–0)");
  });
  it("fails loudly on a missing key, an ambiguous or empty selector, or a null value", () => {
    expect(() => lookup(A, "q.nope")).toThrow();
    expect(() => lookup(A, "q.rows[m=7].v")).toThrow(/matched 0/);
    expect(() => lookup({ r: [{ m: 1 }, { m: 1 }] }, "r[m=1]")).toThrow(/matched 2/);
    expect(() => renderReport("{{q.nil|f2}}", A, [])).toThrow(/null/);
    expect(renderReport("a {{q.rows[m=1].v|f1}} b", A, [])).toEqual({ text: "a 2.5 b", placeholders: 1 });
  });
});

describe("the analysis reads only data that matches its manifest", () => {
  it("stops when a CSV's SHA-256 differs from the one in study.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "pm-study-"));
    for (const f of ["tasks.csv", "runs.csv", "pairs.csv", "pockets.csv"]) writeFileSync(join(dir, f), "task_id\nt1\n");
    const stale = Object.fromEntries(["tasks.csv", "runs.csv", "pairs.csv", "pockets.csv"].map((f) => [f, { rows: 1, sha256: "0".repeat(64) }]));
    expect(() => load(dir, stale)).toThrow(/tasks\.csv does not match study\.json/);
    const { checksums } = load(dir); // no manifest given: hashes are still computed
    expect(checksums["runs.csv"].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(() => load(dir, checksums)).not.toThrow();
  });
});

describe("simulator literals quoted in the report's limits (MODEL_LITERALS) match core", () => {
  const flat = { ...DEFAULT_PHANTOM, forceNoise: 0 };
  it("standoff: contact lies 1.0–1.6 mm from the start of every press, spread over that range", () => {
    const step = 6 / 80; // approach speed ÷ sample rate: contact is found to one sample
    const c = Array.from({ length: 400 }, (_, i) => simulatePress(flat, 0, 90, 0, { maxDepth: 4, maxForce: 4 }, makeRng(i + 1)).contactDepth);
    expect(Math.min(...c)).toBeGreaterThanOrEqual(MODEL_LITERALS.standoff_mm.min - step - 1e-9);
    expect(Math.max(...c)).toBeLessThanOrEqual(MODEL_LITERALS.standoff_mm.max + step + 1e-9);
    expect(Math.max(...c) - Math.min(...c)).toBeGreaterThan(0.5);
  });
  it("normal plugs: target = 1 ± 2.5 % (one value per plug and seed)", () => {
    const allNormal = phantomWith({ 1: "normal", 2: "normal", 3: "normal", 4: "normal", 5: "normal" });
    const v = Array.from({ length: 3000 }, (_, i) => pocketTarget({ ...allNormal, seed: i + 1 }, 3));
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
    expect(m).toBeCloseTo(1, 2);
    expect(sd / MODEL_LITERALS.normal_plug_sd).toBeGreaterThan(0.9);
    expect(sd / MODEL_LITERALS.normal_plug_sd).toBeLessThan(1.1);
  });
  it("wall spread: independent between neighbouring fine cells, correlated only between lattice points", () => {
    // A wall with no pocket effect, so rel = 1 + spread × field. Sample far from the plugs anyway.
    const wall = (seed: number) => ({ ...phantomWith({ 1: "normal", 2: "normal", 3: "normal", 4: "normal", 5: "normal" }), seed });
    const { dx_mm, dth_deg } = MODEL_LITERALS.spread_lattice;
    const corr = (ox: number, oth: number) => {
      const a: number[] = [];
      const b: number[] = [];
      for (let seed = 1; seed <= 8; seed++)
        for (let x = 0; x <= 20; x += dx_mm)
          for (let th = 0; th < 180; th += dth_deg) {
            a.push(trueRelStiffness(wall(seed), x, th));
            b.push(trueRelStiffness(wall(seed), x + ox, th + oth));
          }
      const ma = a.reduce((s, v) => s + v, 0) / a.length;
      const mb = b.reduce((s, v) => s + v, 0) / b.length;
      let sab = 0, saa = 0, sbb = 0;
      for (let i = 0; i < a.length; i++) {
        sab += (a[i] - ma) * (b[i] - mb);
        saa += (a[i] - ma) ** 2;
        sbb += (b[i] - mb) ** 2;
      }
      return sab / Math.sqrt(saa * sbb);
    };
    expect(Math.abs(corr(dx_mm, 0))).toBeLessThan(0.08); // one fine cell along x
    expect(Math.abs(corr(0, dth_deg))).toBeLessThan(0.08); // one fine cell around θ
    expect(Math.abs(corr(2 * dx_mm, 0))).toBeLessThan(0.08); // the coarse step
    expect(corr(dx_mm / 2, 0)).toBeGreaterThan(0.5); // halfway between lattice points: never pressed
  });
});

describe("the committed analysis keeps to its units of observation (review round 1)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const A: any = JSON.parse(readFileSync(resolve(here, "../../../docs/study/data/analysis/analysis.json"), "utf8"));
  it("weak-lump hit rates are on 30 distinct walls per point, never pooled over the other kind's level", () => {
    for (const g of ["full", "section", "demo"])
      for (const d of A.q3.subtle[g]) {
        expect(d.walls).toBe(30);
        expect(d.hit.n).toBe(d.walls * d.pockets_per_wall);
        expect(d.pockets_per_wall).toBeLessThanOrEqual(2);
        expect(d.walls_all_hit.n).toBe(30);
      }
    for (const d of A.q3.contrast) expect(d.centre_rel.n).toBeLessThanOrEqual(60);
  });
  it("pooled agreement counts carry no interval", () => {
    const pools = [A.q2.all, A.q2.without_finer_grid, A.q2.documented_noise, ...Object.values(A.q2.by_experiment).flatMap((r) => Object.values(r as object))];
    for (const p of pools) {
      expect(Object.keys(p.same_outcomes)).toEqual(["k", "n", "rate"]);
      expect(Object.keys(p.same_inclusions)).toEqual(["k", "n", "rate"]);
    }
  });
  it("the demo sector's all-combinations strata carry no interval; the 30 walls do (review round 2)", () => {
    // 64 contents on the same 30 seeds: 270 or 810 runs are not 270 or 810 independent walls.
    for (const d of A.q1.by_lumps.demo.filter((x: { combinations: number }) => x.combinations > 1)) {
      expect(d.independent).toBe(false);
      expect(d.walls).toBe(30);
      expect(d.n).toBe(30 * d.combinations);
      expect(d.same_outcomes.lo).toBeNull();
      expect(d.all_correct_adaptive.hi).toBeNull();
      expect(d.ratio_mean_ci.lo).toBeNull();
      expect(d.walls_all_same_outcomes.n).toBe(30);
      expect(d.walls_all_same_outcomes.lo).toBeGreaterThan(0.88);
      expect(d.walls_all_same_outcomes.lo).toBeLessThan(0.89);
    }
    // Full tube and section: one wall per combination, so the intervals stay.
    for (const g of ["full", "section"])
      for (const d of A.q1.by_lumps[g]) {
        expect(d.independent).toBe(true);
        expect(d.walls).toBe(d.n);
        if (d.n > 1) expect(d.same_outcomes.lo).not.toBeNull();
      }
    expect(A.q1.contents_all.demo.independent).toBe(false);
    expect(A.q1.contents_all.demo.same_outcomes.lo).toBeNull();
    expect(A.q1.contents_all.demo.adaptive.fa_per_run.lo).toBeNull();
  });
  it("the same data gets the same interval wherever it is reported (review round 2)", () => {
    // Full tube, 2× wall spread: raster had no stiffer false alarms, so its false alarms per run
    // and its softer false alarms per run are the same 30 numbers.
    for (const drift of [true, false]) {
      const d = A.q1.noise.full.find((x: { spread: number; noise: number; drift: boolean }) => x.spread === 2 && x.noise === 1 && x.drift === drift);
      expect(d.raster.stiffer_fa_per_run.est).toBe(0);
      expect(d.raster.softer_fa_per_run).toEqual(d.raster.fa_per_run);
    }
    expect(A.methods.bootstrap_resamples).toBe(BOOTSTRAP_B);
  });
  it("weak lumps: the wall-level test uses each of the 30 walls once", () => {
    const o = A.q3.subtle_overall;
    expect(o.cells_total).toBe(12);
    expect(o.cells_adaptive_worse + o.cells_raster_worse + o.cells_tied).toBe(12);
    expect(o.walls.walls).toBe(30);
    expect(o.walls.adaptive_worse + o.walls.raster_worse + o.walls.tied).toBe(30);
    expect(o.walls.sign_p).toBeCloseTo(mcnemarExact(o.walls.adaptive_worse, o.walls.raster_worse)!, 12);
    for (const w of o.by_region_noise) expect(w.walls).toBe(30);
    // Every adaptive miss is either never refined or refined; raster misses add up by pocket.
    expect(o.mechanism.adaptive_never_refined + o.mechanism.adaptive_refined).toBe(o.mechanism.adaptive_misses);
    expect(o.mechanism.raster_hard_misses_by_pocket.p1 + o.mechanism.raster_hard_misses_by_pocket.p4 + o.mechanism.raster_soft_misses).toBe(o.mechanism.raster_misses);
    expect(o.mechanism.hard_scorings_by_pocket).toEqual({ p1: 180, p4: 120 });
    expect(o.mechanism.drift_settings).toEqual([true]);
  });
  it("alignment: 30 walls per offset, counts over offsets are tallies, and the planned position equals the baseline cell", () => {
    for (const g of ["full", "section"]) {
      const groups = A.q2.alignment[g];
      expect(groups.map((d: { diameter: number; coarse: string }) => `${d.diameter}|${d.coarse}`)).toEqual(["20|default", "20|coarser", "10|default"]);
      for (const d of groups) {
        expect(d.rows.length).toBe(d.offsets);
        for (const r of d.rows) expect(r.n).toBe(30);
        expect(Object.keys(d.adaptive_runs_all_correct)).toEqual(["k", "n", "rate"]);
        expect(Object.keys(d.adaptive_lumps_hit)).toEqual(["k", "n", "rate"]);
        expect(d.adaptive_lumps_hit.n).toBe(d.offsets * 30 * 3);
      }
      const d20 = groups[0];
      expect(d20.offsets).toBe(30);
      expect(d20.offsets_on_fine_lattice).toBe(24);
      expect(d20.ratio_planned).toBeCloseTo(A.q1.planner[g].find((x: { margin: number; coarse: string; noise: number }) => x.margin === 1 && x.coarse === "default" && x.noise === 1).ratio.median, 12);
      // Geometry, by hand: pockets 1 and 2 are 5° (3.36 mm of arc) from a 15° coarse row; pocket 4 is on one.
      expect(d20.planned_lump_to_coarse_max_mm).toBeCloseTo((5 * Math.PI * 38.45) / 180, 9);
    }
    // Half the diagonal of a coarse cell on the wall: 5 mm × 7.5° and 10 mm × 15° at r = 38.45 mm.
    expect(A.q2.coarse_half_diagonal_mm.default).toBeCloseTo(Math.hypot(5, (7.5 * Math.PI * 38.45) / 180), 9);
    expect(A.q2.coarse_half_diagonal_mm.coarser).toBeCloseTo(Math.hypot(10, (15 * Math.PI * 38.45) / 180), 9);
  });
  it("its checksums are the ones in study.json", () => {
    const study = JSON.parse(readFileSync(resolve(here, "../../../docs/study/data/study.json"), "utf8"));
    expect(A.data_checksums).toEqual(study.files);
  });
});
