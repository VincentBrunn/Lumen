// Task 02b B2: the study harness (ui/core/study) is faithful to core and deterministic.
// SIMULATION ONLY. These tests guard the study's copies and overrides, not the app.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONTENT_REL, DEFAULT_PHANTOM, POCKETS, trueRelStiffness } from "../src/phantom";
import { DEFAULT_GRID, FULL_REGION, DEMO_REGION, refinePoints, gridPoints } from "../src/planner";
import { VALIDATION_REGION } from "../src/fixtures";
import { DEFAULT_LIMITS, simulateRun } from "../src/simrun";
import { DEFAULT_THRESHOLDS, pocketsInRegion } from "../src/metrics";
import { ALIGN_OFFSETS, ALIGN_OFFSETS_DEFAULT_CELL, BASE, COARSE, FINE, FULL_DESIGN, QUICK_DESIGN, REGIONS, buildDesign, contentsCode, contentsOf } from "../study/design";
import { refinePointsMargin, simulateAdaptiveMargin } from "../study/margin";
import { DEFAULT_OVERRIDES, phantomPristine, withOverrides } from "../study/overrides";
import { STARTED_AT, configFor, phantomFor, rasterKey, runUnit } from "../study/measure";
import { buildTables, planUnits, toCsv } from "../study/tables";
import type { Grid, Region, Run, ScanConfig, Thresholds } from "../src/types";

const HEAVY_MS = 60_000;
const strip = (r: Partial<Run>) => {
  const { id: _id, ...rest } = r as Run;
  return JSON.stringify(rest);
};
const adaptiveCfg = (region: Region, grid: Grid = DEFAULT_GRID, thresholds: Thresholds = DEFAULT_THRESHOLDS): ScanConfig => ({
  mode: "adaptive",
  region,
  grid,
  limits: DEFAULT_LIMITS,
  thresholds,
  groundTruth: DEFAULT_PHANTOM.contents,
});

describe("study margin copy (study/margin.ts)", () => {
  it("margin 1 is core's refinePoints for any flagged set (property)", () => {
    const regions = [FULL_REGION, VALIDATION_REGION, DEMO_REGION];
    const coarse = gridPoints(VALIDATION_REGION, DEFAULT_GRID.coarse, "coarse");
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 }), fc.subarray(coarse.map((_, i) => i), { maxLength: 40 }), (ri, idx) => {
        const region = regions[ri];
        const flagged = idx.map((i) => coarse[i]);
        const a = refinePointsMargin(region, DEFAULT_GRID, flagged, [], 1);
        const b = refinePoints(region, DEFAULT_GRID, flagged, []);
        expect(a).toEqual(b);
      }),
      { numRuns: 60 },
    );
  });

  it("a larger margin never drops a refine point (m0 ⊆ m1 ⊆ m2), and m0 is just the flagged cells", () => {
    const flagged = [{ x: 40, theta: 285 }, { x: 100, theta: 300 }];
    const k = (p: { x: number; theta: number }) => `${p.x}|${p.theta}`;
    const [m0, m1, m2] = [0, 1, 2].map((m) => new Set(refinePointsMargin(FULL_REGION, DEFAULT_GRID, flagged, [], m).map(k)));
    for (const p of m0) expect(m1.has(p)).toBe(true);
    for (const p of m1) expect(m2.has(p)).toBe(true);
    // Coarse cell 10 mm × 15°: fine points within ±5 mm and ±7.5° → 3 × 3 per cell.
    expect(m0.size).toBe(18);
    // + one fine cell each side: 5 × 5; + two: 7 × 7.
    expect(m1.size).toBe(50);
    expect(m2.size).toBe(98);
  });

  it(
    "margin 1 reproduces core simulateRun press for press (regions × grids × seeds and thresholds)",
    () => {
      const grids: Grid[] = [DEFAULT_GRID, { coarse: COARSE.coarser, fine: FINE }, { coarse: COARSE.finer, fine: FINE }];
      for (const region of [FULL_REGION, VALIDATION_REGION, DEMO_REGION])
        for (const grid of grids)
          for (const [seed, th] of [[571, DEFAULT_THRESHOLDS], [3, { stiffer: 1.3, softer: 0.8 }]] as const) {
            const phantom = { ...DEFAULT_PHANTOM, seed };
            const core = simulateRun(adaptiveCfg(region, grid, th), { phantom, seed, startedAt: STARTED_AT });
            const { flagged, ...copy } = simulateAdaptiveMargin(adaptiveCfg(region, grid, th), { phantom, seed, startedAt: STARTED_AT }, 1);
            expect(strip(copy)).toBe(strip(core));
            expect(flagged).toBeGreaterThan(0);
          }
    },
    HEAVY_MS,
  );
});

describe("phantom overrides (study/overrides.ts)", () => {
  it("default overrides give exactly core's run", () => {
    const cfg = adaptiveCfg(VALIDATION_REGION);
    const plain = simulateRun(cfg, { startedAt: STARTED_AT });
    const over = withOverrides(DEFAULT_OVERRIDES, () => simulateRun(cfg, { startedAt: STARTED_AT }));
    expect(strip(over)).toBe(strip(plain));
  });

  it("non-default overrides are restored after a normal return", () => {
    // Review round 2: with default overrides "restored" is true whether or not anything is put back.
    const before = JSON.stringify({ CONTENT_REL, POCKETS });
    const inside = withOverrides({ hardRel: 2, softRel: 0.6, diameter: 12, shiftX: 5, shiftTheta: 10 }, () => {
      expect(phantomPristine()).toBe(false);
      return JSON.stringify({ CONTENT_REL, POCKETS });
    });
    expect(inside).not.toBe(before);
    expect(phantomPristine()).toBe(true);
    expect(JSON.stringify({ CONTENT_REL, POCKETS })).toBe(before);
  });

  it("a shift moves every pocket centre rigidly, wraps θ, and is restored", () => {
    const at = (x: number, th: number) => trueRelStiffness({ ...DEFAULT_PHANTOM, spread: 0 }, x, th);
    const planned = POCKETS.map((p) => [p.x, p.theta]);
    withOverrides({ ...DEFAULT_OVERRIDES, shiftX: 7.5, shiftTheta: 12.5 }, () => {
      expect(POCKETS.map((p) => [p.x, p.theta])).toEqual(planned.map(([x, th]) => [x + 7.5, th + 12.5]));
      expect(at(47.5, 302.5)).toBeCloseTo(3.0, 9); // pocket 1 (hard) is now here
      // The planned centre is now 11.25 mm from the lump's centre (7.5 mm and 12.5° = 8.39 mm of
      // arc): a quarter of the way down the 5 mm falloff, weight 0.84, so 3^0.84 = 2.53.
      expect(at(40, 290)).toBeGreaterThan(2.45);
      expect(at(40, 290)).toBeLessThan(2.6);
      // The mirror point, 11.25 mm from the planned centre, is 22.5 mm from the moved one: plain wall.
      expect(at(32.5, 277.5)).toBe(1);
      expect(pocketsInRegion(VALIDATION_REGION).map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
    });
    withOverrides({ ...DEFAULT_OVERRIDES, shiftTheta: 100 }, () => {
      expect(POCKETS[3].theta).toBe(40); // pocket 4: 300° + 100° wraps to 40°
      expect(at(100, 40)).toBeCloseTo(3.0, 9);
    });
    expect(POCKETS.map((p) => [p.x, p.theta])).toEqual(planned);
    expect(at(32.5, 277.5)).toBeGreaterThan(2.45); // back inside pocket 1's falloff
    expect(phantomPristine()).toBe(true);
  });

  it("overrides take effect inside and are restored after a throw", () => {
    const at = (x: number, th: number) => trueRelStiffness({ ...DEFAULT_PHANTOM, spread: 0 }, x, th);
    expect(at(40, 290)).toBeCloseTo(3.0, 9);
    withOverrides({ hardRel: 1.5, softRel: 0.7, diameter: 10 }, () => {
      expect(at(40, 290)).toBeCloseTo(1.5, 9);
      expect(CONTENT_REL.soft).toBe(0.7);
      expect(POCKETS.every((p) => p.diameter === 10)).toBe(true);
    });
    expect(() =>
      withOverrides({ hardRel: 2, softRel: 0.7, diameter: 15 }, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(phantomPristine()).toBe(true);
    expect(CONTENT_REL.hard).toBe(3.0);
    expect(POCKETS.map((p) => p.diameter)).toEqual([20, 20, 20, 20, 20]);
  });
});

describe("study design (study/design.ts)", () => {
  const tasks = buildDesign(FULL_DESIGN);

  it("the baseline phantom with seed 571 is core's DEFAULT_PHANTOM", () => {
    expect(phantomFor({ ...BASE, region: "full" }, 571)).toEqual(DEFAULT_PHANTOM);
    expect(contentsOf(contentsCode(DEFAULT_PHANTOM.contents))).toEqual(DEFAULT_PHANTOM.contents);
  });

  it("every condition outside reproduce and contents_all has at least 30 seeds", () => {
    const n = new Map<string, number>();
    for (const t of tasks) {
      if (t.experiment === "reproduce" || t.experiment === "contents_all") continue;
      const k = `${t.experiment}|${t.c.region}|${t.condition}`;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
    expect(n.size).toBeGreaterThan(300);
    expect(Math.min(...n.values())).toBeGreaterThanOrEqual(30);
  });

  it("alignment: every fine-lattice position of one coarser cell, half-cell positions, all pockets inside the section", () => {
    const al = tasks.filter((t) => t.experiment === "alignment");
    expect(new Set(al.map((t) => t.c.region))).toEqual(new Set(["full", "section"]));
    const offs = (f: (t: (typeof al)[number]) => boolean) => new Set(al.filter(f).map((t) => `${t.c.shiftX}|${t.c.shiftTheta}`));
    const d20 = offs((t) => t.c.diameter === 20 && t.c.coarse === "coarser" && t.c.region === "section");
    expect(d20.size).toBe(30);
    // On the lattice: each (x mod 20 mm, θ mod 30°) position on the 5 mm × 5° lattice exactly once.
    const onLattice = [...d20].map((k) => k.split("|").map(Number)).filter(([x, th]) => x % 5 === 0 && th % 5 === 0);
    expect(new Set(onLattice.map(([x, th]) => `${((x % 20) + 20) % 20}|${th % 30}`)).size).toBe(24);
    expect(onLattice.length).toBe(24);
    expect(ALIGN_OFFSETS.length).toBe(30);
    // The default grid sees each of its 6 on-lattice and 6 half-cell positions (mod 10 mm × 15°) in the Ø10 set.
    expect(ALIGN_OFFSETS_DEFAULT_CELL.length).toBe(12);
    expect(new Set(ALIGN_OFFSETS_DEFAULT_CELL.map(([x, th]) => `${x % 10}|${th % 15}`)).size).toBe(12);
    expect(offs((t) => t.c.diameter === 10)).toEqual(new Set(ALIGN_OFFSETS_DEFAULT_CELL.map(([x, th]) => `${x}|${th}`)));
    // Every shifted pocket stays inside the 100 mm section, so the same five pockets are scored at every offset.
    for (const [sx, sth] of ALIGN_OFFSETS)
      for (const p of POCKETS) {
        expect(p.x + sx).toBeGreaterThanOrEqual(VALIDATION_REGION.x0);
        expect(p.x + sx).toBeLessThanOrEqual(VALIDATION_REGION.x1);
        expect(p.theta + sth).toBeLessThan(360);
      }
    // Everything else in the design leaves the pockets where they are planned.
    expect(tasks.filter((t) => t.experiment !== "alignment").every((t) => t.c.shiftX === 0 && t.c.shiftTheta === 0)).toBe(true);
    // The unshifted alignment cell is the baseline simulation (same raster key), not a new one.
    const zero = al.find((t) => t.c.shiftX === 0 && t.c.shiftTheta === 0 && t.c.diameter === 20 && t.c.coarse === "default" && t.c.region === "section" && t.seed === 1)!;
    expect(rasterKey(zero.c, 1)).toBe(rasterKey({ ...BASE, region: "section" }, 1));
    const moved = al.find((t) => t.c.shiftX === 5 && t.c.shiftTheta === 0 && t.c.diameter === 20 && t.c.region === "section" && t.seed === 1)!;
    expect(rasterKey(moved.c, 1)).not.toBe(rasterKey(zero.c, 1));
  });

  it("alignment: a shifted run scores the moved pockets (hit at the planned layout, missed between coarser presses)", () => {
    // Section, seed 1. Planned layout: both grids find all three lumps. Shift (10 mm, 10°): the
    // soft pocket's centre is 14.2 mm from the nearest 20 mm × 30° press and the coarser grid loses it.
    const unit = (shiftX: number, shiftTheta: number) => {
      const c = { ...BASE, region: "section" as const, shiftX, shiftTheta };
      return runUnit({ seed: 1, c, variants: [c, { ...c, coarse: "coarser" as const }] });
    };
    const planned = unit(0, 0);
    expect(planned.variants.map((v) => v.adaptive.all_correct)).toEqual([true, true]);
    const moved = unit(10, 10);
    expect(moved.raster.all_correct).toBe(true);
    expect(moved.variants[0].adaptive.all_correct).toBe(true);
    expect(moved.variants[1].adaptive).toMatchObject({ all_correct: false, soft_hits: 0, soft_misses: 1, hard_hits: 2 });
    expect(moved.variants[1].adaptive.pockets.find((p) => p.pocket === 2)).toMatchObject({ outcome: "miss", fine_in_pocket: 0 });
    expect(planned.variants[1].adaptive.pockets.find((p) => p.pocket === 2)!.fine_in_pocket).toBeGreaterThan(0);
    expect(planned.raster.pockets.every((p) => p.fine_in_pocket === null)).toBe(true);
    expect(phantomPristine()).toBe(true);
  });

  it("contents_all covers all 4^5 combinations in the full tube and the section, and all 64 demo combinations", () => {
    const codes = (r: string) => new Set(tasks.filter((t) => t.experiment === "contents_all" && t.c.region === r).map((t) => t.c.contents));
    expect(codes("full").size).toBe(1024);
    expect(codes("section").size).toBe(1024);
    expect(codes("demo").size).toBe(64);
  });

  it("every coarse grid tiles every region: spans are whole multiples of the step, or the last cell reaches the edge (F3)", () => {
    for (const region of Object.values(REGIONS))
      for (const step of Object.values(COARSE)) {
        expect(Number.isInteger(step.dx / FINE.dx) && Number.isInteger(step.dth / FINE.dth)).toBe(true);
        const xs = gridPoints(region, step, "coarse").map((p) => p.x);
        expect(Math.max(...xs) + step.dx / 2).toBeGreaterThanOrEqual(region.x1 - 1e-9);
        expect((region.th1 - region.th0) % step.dth).toBe(0);
      }
  });

  it("configFor carries the condition's thresholds, grid and ground truth", () => {
    const c = { ...BASE, region: "demo" as const, stiffer: 1.8, softer: 0.6, coarse: "coarser" as const, contents: "HHNHN" };
    const cfg = configFor(c, "adaptive");
    expect(cfg.thresholds).toEqual({ stiffer: 1.8, softer: 0.6 });
    expect(cfg.grid).toEqual({ coarse: COARSE.coarser, fine: FINE });
    expect(cfg.region).toEqual(DEMO_REGION);
    expect(cfg.groundTruth).toEqual({ 1: "hard", 2: "hard", 3: "normal", 4: "hard", 5: "normal" });
  });
});

describe("study runner (study/measure.ts, study/tables.ts)", () => {
  it(
    "the reproduce tasks give the docs/decisions.md numbers (572 vs 2,232; 452 vs 1,512; demo 117)",
    () => {
      const want = { full: [572, 2232, 18, 67], section: [452, 1512, 14, 45], demo: [117, 247, 3.5, 7.2] } as const;
      for (const region of ["full", "section", "demo"] as const) {
        const out = runUnit({ seed: 571, c: { ...BASE, region }, variants: [{ ...BASE, region }] });
        const a = out.variants[0].adaptive;
        const [ap, rp, am, rm] = want[region];
        expect([a.presses, out.raster.presses]).toEqual([ap, rp]);
        expect(Math.abs(a.minutes - am)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(out.raster.minutes - rm)).toBeLessThanOrEqual(0.5);
        expect(out.variants[0].pair.same_inclusions).toBe(true);
        expect(a.all_correct && out.raster.all_correct).toBe(true);
      }
    },
    HEAVY_MS,
  );

  it(
    "the quick design builds byte-identical tables twice, and units are shared only between identical simulations",
    () => {
      const tasks = buildDesign(QUICK_DESIGN).filter((t) => t.c.region === "demo");
      const build = () => {
        const { units, taskUnit } = planUnits(tasks);
        const results = units.map((u) => runUnit({ seed: u.seed, c: u.c, variants: u.variants }));
        const t = buildTables(tasks, taskUnit, results);
        return [toCsv(t.tasks, "tasks"), toCsv(t.runs, "runs"), toCsv(t.pairs, "pairs"), toCsv(t.pockets, "pockets")];
      };
      const a = build();
      const b = build();
      expect(a).toEqual(b);
      expect(a[1].split("\n").length - 2).toBe(2 * tasks.length);
      const { units, taskUnit } = planUnits(tasks);
      tasks.forEach((t, i) => {
        const u = units[taskUnit[i].unit];
        expect(rasterKey(t.c, t.seed)).toBe(u.key);
        expect(u.variants[taskUnit[i].variant].margin).toBe(t.c.margin);
        expect(u.variants[taskUnit[i].variant].coarse).toBe(t.c.coarse);
      });
    },
    HEAVY_MS,
  );

  it("toCsv rejects ragged rows and writes empty cells for null", () => {
    expect(toCsv([{ a: 1, b: null }, { a: 2, b: "x,y" }], "t")).toBe('a,b\n1,\n2,"x,y"\n');
    expect(() => toCsv([{ a: 1 }, { b: 1 }], "t")).toThrow("row columns differ");
  });
});
