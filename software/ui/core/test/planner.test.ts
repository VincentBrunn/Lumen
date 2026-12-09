// B1 (task 02b): planner properties. Everything here runs on the planner alone, no physics.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  DEMO_REGION,
  FULL_REGION,
  Planner,
  VALIDATION_REGION,
  angleDiff,
  countCoarse,
  countRaster,
  gridPoints,
  inRegion,
  refinePoints,
  wrapDeg,
} from "../src/index";
import type { Grid, Press, Region, StiffClass } from "../src/types";
import { key, mkPress } from "./helpers";

// ---------- arbitraries ----------

/** Grids where the coarse step is an integer multiple of the fine step on both axes (the documented case). */
const gridArb: fc.Arbitrary<Grid> = fc
  .record({
    fdx: fc.constantFrom(2.5, 5, 10),
    mx: fc.integer({ min: 1, max: 3 }),
    fdth: fc.constantFrom(3, 5, 6, 10),
    mth: fc.integer({ min: 1, max: 4 }),
  })
  .map(({ fdx, mx, fdth, mth }) => ({ coarse: { dx: fdx * mx, dth: fdth * mth }, fine: { dx: fdx, dth: fdth } }));

/** Regions inside the 0–150 mm travel: full turns (any start angle) or sectors, including ones that cross 0/360. */
const regionArb: fc.Arbitrary<Region> = fc
  .record({
    x0: fc.integer({ min: 0, max: 140 }),
    xspan: fc.integer({ min: 0, max: 150 }),
    th0: fc.integer({ min: 0, max: 359 }),
    full: fc.boolean(),
    thspan: fc.integer({ min: 0, max: 359 }),
  })
  .map(({ x0, xspan, th0, full, thspan }) => ({
    x0,
    x1: Math.min(150, x0 + xspan),
    th0,
    th1: th0 + (full ? 360 : thspan),
  }));

/** Which coarse cells read abnormal: an arbitrary deterministic function of position. */
const clsFnArb = fc.func<[number, number], StiffClass>(fc.constantFrom("normal", "normal", "normal", "stiffer", "softer"));

/** Drive an adaptive planner to completion, classifying each press with `cls`. */
function runAdaptive(region: Region, grid: Grid, cls: (x: number, th: number) => StiffClass) {
  const planner = new Planner("adaptive", region, grid);
  const presses: Press[] = [];
  for (let guard = 0; guard < 200_000; guard++) {
    const pt = planner.next(presses);
    if (!pt) break;
    presses.push(mkPress(presses.length + 1, pt.x, pt.theta, pt.pass, { cls: cls(pt.x, pt.theta) }));
  }
  return { planner, presses };
}

/** Is `v` on the lattice a + i·step (angles compared modulo 360)? */
const onLattice = (v: number, a: number, step: number) => {
  const i = (v - a) / step;
  return Math.abs(i - Math.round(i)) < 1e-6;
};
const onThetaLattice = (th: number, th0: number, step: number) => {
  const r = wrapDeg(th - th0);
  return onLattice(r, 0, step) || Math.abs(r - 360) < 1e-6;
};

const PROP_RUNS = { numRuns: 150 };
/**
 * Explicit timeout for the heaviest properties (~0.4–1.5 s alone). Vitest's 5 s default was hit
 * under machine load (several suites at once), which made `npm test` flaky. The checks are unchanged.
 */
const HEAVY_MS = 60_000;

// ---------- documented counts ----------

describe("planner: documented grid counts (docs/data-model.md)", () => {
  it("coarse 16 × 24 = 384 and fine 31 × 72 = 2,232 over the full tube", () => {
    expect(countCoarse(FULL_REGION)).toBe(384);
    expect(countRaster(FULL_REGION)).toBe(2232);
  });
  it("the 100 mm validation section is 21 × 72 = 1,512 fine and 11 × 24 = 264 coarse", () => {
    expect(countRaster(VALIDATION_REGION)).toBe(1512);
    expect(countCoarse(VALIDATION_REGION)).toBe(264);
  });
  it("the demo sector (60 mm × 90°) is 7 × 7 coarse and 13 × 19 fine, both ends included", () => {
    expect(countCoarse(DEMO_REGION)).toBe(49);
    expect(countRaster(DEMO_REGION)).toBe(13 * 19);
  });
});

// ---------- general properties ----------

describe("planner: properties over random regions, grids and coarse outcomes", () => {
  it("every planned press is inside the region and on its pass's lattice", () => {
    fc.assert(
      fc.property(regionArb, gridArb, clsFnArb, (region, grid, cls) => {
        const { presses } = runAdaptive(region, grid, cls);
        const raster = gridPoints(region, grid.fine, "raster");
        // Same checks per point as before, collected and asserted once: thousands of expect calls
        // with template messages per case made this test take 1–2 s alone (see HEAVY_MS).
        const bad: string[] = [];
        for (const p of [...presses, ...raster]) {
          const step = p.pass === "coarse" ? grid.coarse : grid.fine;
          if (!inRegion(p.x, p.theta, region)) bad.push(`${p.pass} ${p.x},${p.theta}: outside region`);
          if (!(p.theta >= 0 && p.theta < 360)) bad.push(`${p.pass} θ ${p.theta}: not in [0, 360)`);
          if (!onLattice(p.x, region.x0, step.dx)) bad.push(`${p.pass} x ${p.x}: off lattice`);
          if (!onThetaLattice(p.theta, region.th0, step.dth)) bad.push(`${p.pass} θ ${p.theta}: off lattice`);
        }
        expect(bad).toEqual([]);
      }),
      PROP_RUNS,
    );
  }, HEAVY_MS);

  it("no point is pressed twice, in raster or adaptive (coarse/fine coincidences included)", () => {
    fc.assert(
      fc.property(regionArb, gridArb, clsFnArb, (region, grid, cls) => {
        const { presses } = runAdaptive(region, grid, cls);
        const ks = presses.map((p) => key(p.x, p.theta));
        expect(new Set(ks).size).toBe(ks.length);
        const rk = gridPoints(region, grid.fine, "raster").map((p) => key(p.x, p.theta));
        expect(new Set(rk).size).toBe(rk.length);
      }),
      PROP_RUNS,
    );
  });

  it("adaptive ⊆ raster on the fine lattice", () => {
    fc.assert(
      fc.property(regionArb, gridArb, clsFnArb, (region, grid, cls) => {
        const { presses } = runAdaptive(region, grid, cls);
        const raster = new Set(gridPoints(region, grid.fine, "raster").map((p) => key(p.x, p.theta)));
        for (const p of presses) expect(raster.has(key(p.x, p.theta)), `${p.pass} ${p.x},${p.theta}`).toBe(true);
      }),
      PROP_RUNS,
    );
  });

  it("refinement is exactly the fine points within (coarse half-cell + one fine cell) of a flagged coarse cell", () => {
    fc.assert(
      fc.property(regionArb, gridArb, clsFnArb, (region, grid, cls) => {
        const { presses, planner } = runAdaptive(region, grid, cls);
        const flagged = presses.filter((p) => p.pass === "coarse" && p.cls !== "normal");
        expect(planner.flagged.map((f) => key(f.x, f.theta)).sort()).toEqual(flagged.map((f) => key(f.x, f.theta)).sort());
        const hx = grid.coarse.dx / 2 + grid.fine.dx;
        const hth = grid.coarse.dth / 2 + grid.fine.dth;
        const near = (x: number, th: number) =>
          flagged.some((c) => Math.abs(x - c.x) <= hx + 1e-6 && Math.abs(angleDiff(c.theta, th)) <= hth + 1e-6);
        const coarseKeys = new Set(presses.filter((p) => p.pass === "coarse").map((p) => key(p.x, p.theta)));
        const fineKeys = new Set(presses.filter((p) => p.pass === "fine").map((p) => key(p.x, p.theta)));
        const bad: string[] = [];
        // Soundness: every fine press is in some flagged cell's margin box.
        for (const p of presses.filter((q) => q.pass === "fine")) if (!near(p.x, p.theta)) bad.push(`fine ${key(p.x, p.theta)}: outside every margin box`);
        // Completeness: every fine lattice point in a margin box was pressed, by the fine or the coarse pass.
        for (const p of gridPoints(region, grid.fine, "raster")) {
          const k = key(p.x, p.theta);
          if (near(p.x, p.theta)) { if (!(fineKeys.has(k) || coarseKeys.has(k))) bad.push(`${k}: in a margin box, not pressed`); }
          else if (fineKeys.has(k)) bad.push(`${k}: refined outside every margin box`);
        }
        expect(bad).toEqual([]);
      }),
      PROP_RUNS,
    );
  }, HEAVY_MS);

  it("with no coarse cell flagged, adaptive is the coarse pass alone", () => {
    fc.assert(
      fc.property(regionArb, gridArb, (region, grid) => {
        const { presses, planner } = runAdaptive(region, grid, () => "normal");
        expect(presses.every((p) => p.pass === "coarse")).toBe(true);
        expect(presses.length).toBe(gridPoints(region, grid.coarse, "coarse").length);
        expect(planner.phase).toBe("done");
        expect(planner.planned).toBe(presses.length);
      }),
      PROP_RUNS,
    );
  });

  it("with every coarse cell flagged, adaptive presses exactly the raster set", () => {
    fc.assert(
      fc.property(regionArb, gridArb, (region, grid) => {
        const { presses } = runAdaptive(region, grid, () => "stiffer");
        const a = presses.map((p) => key(p.x, p.theta)).sort();
        const r = gridPoints(region, grid.fine, "raster").map((p) => key(p.x, p.theta)).sort();
        expect(a).toEqual(r);
      }),
      PROP_RUNS,
    );
  });

  it("raster order is one approach direction: x ascending, then θ ascending from the region start", () => {
    fc.assert(
      fc.property(regionArb, gridArb, (region, grid) => {
        const pts = gridPoints(region, grid.fine, "raster");
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const sameRowAscending = a.x === b.x && wrapDeg(a.theta - region.th0) < wrapDeg(b.theta - region.th0);
          expect(a.x < b.x || sameRowAscending, `${a.x},${a.theta} → ${b.x},${b.theta}`).toBe(true);
        }
      }),
      PROP_RUNS,
    );
  });

  it("planned count = issued + queued, and settles at the number pressed", () => {
    fc.assert(
      fc.property(regionArb, gridArb, clsFnArb, (region, grid, cls) => {
        const planner = new Planner("adaptive", region, grid);
        const presses: Press[] = [];
        for (;;) {
          const before = planner.planned;
          const pt = planner.next(presses);
          if (!pt) break;
          presses.push(mkPress(presses.length + 1, pt.x, pt.theta, pt.pass, { cls: cls(pt.x, pt.theta) }));
          expect(planner.planned).toBeGreaterThanOrEqual(before); // only grows (refinement adds)
          expect(planner.planned).toBe(presses.length + planner.remaining.length);
        }
        expect(planner.planned).toBe(presses.length);
        expect(planner.next(presses)).toBeNull(); // stays done
      }),
      { numRuns: 60 },
    );
  });
});

// ---------- documented refine margin, concrete cases ----------

describe("planner: refine margin is one fine cell beyond the flagged coarse cell", () => {
  const fineAround = (region: Region, c: { x: number; theta: number }, done: Press[] = []) =>
    refinePoints(region, DEFAULT_GRID, [c], done);

  it("an interior flagged cell refines a 5 × 5 fine block (±10 mm, ±10°)", () => {
    const pts = fineAround(FULL_REGION, { x: 70, theta: 180 });
    expect(pts.length).toBe(25);
    expect(new Set(pts.map((p) => p.x))).toEqual(new Set([60, 65, 70, 75, 80]));
    expect(new Set(pts.map((p) => p.theta))).toEqual(new Set([170, 175, 180, 185, 190]));
  });

  it("the coarse press at the centre is not pressed again", () => {
    const pts = fineAround(FULL_REGION, { x: 70, theta: 180 }, [mkPress(1, 70, 180, "coarse", { cls: "stiffer" })]);
    expect(pts.length).toBe(24);
    expect(pts.some((p) => p.x === 70 && p.theta === 180)).toBe(false);
  });

  it("wraps across θ = 0/360 on a full turn", () => {
    const pts = fineAround(FULL_REGION, { x: 70, theta: 0 });
    expect(new Set(pts.map((p) => p.theta))).toEqual(new Set([350, 355, 0, 5, 10]));
  });

  it("is clipped at the region edge (x = 0 keeps 0, 5, 10 mm)", () => {
    const pts = fineAround(FULL_REGION, { x: 0, theta: 90 });
    expect(new Set(pts.map((p) => p.x))).toEqual(new Set([0, 5, 10]));
    expect(pts.length).toBe(15);
  });

  it("is clipped to a sector (no fine press outside the demo sector)", () => {
    const pts = fineAround(DEMO_REGION, { x: 25, theta: 210 });
    expect(pts.every((p) => inRegion(p.x, p.theta, DEMO_REGION))).toBe(true);
    expect(new Set(pts.map((p) => p.theta))).toEqual(new Set([210, 215, 220]));
  });

  it("points just beyond the margin (15 mm, 15°) are not refined", () => {
    const pts = fineAround(FULL_REGION, { x: 70, theta: 180 });
    expect(pts.some((p) => Math.abs(p.x - 70) > 10)).toBe(false);
    expect(pts.some((p) => Math.abs(angleDiff(180, p.theta)) > 10)).toBe(false);
  });
});

// ---------- coverage ----------

describe("planner: coarse pass covers the region", () => {
  /** Every raster point lies inside the footprint of some coarse cell. */
  const covered = (region: Region, grid: Grid) => {
    const coarse = gridPoints(region, grid.coarse, "coarse");
    return gridPoints(region, grid.fine, "raster").filter(
      (p) =>
        !coarse.some(
          (c) => Math.abs(c.x - p.x) <= grid.coarse.dx / 2 + 1e-6 && Math.abs(angleDiff(c.theta, p.theta)) <= grid.coarse.dth / 2 + 1e-6,
        ),
    );
  };

  it("for the documented regions every fine point sits in a coarse cell", () => {
    for (const r of [FULL_REGION, VALIDATION_REGION, DEMO_REGION]) expect(covered(r, DEFAULT_GRID)).toEqual([]);
  });

  it("when the spans are whole multiples of the coarse step, coverage holds for any grid", () => {
    fc.assert(
      fc.property(gridArb, fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 359 }), (grid, nx, nth, th0) => {
        const region = { x0: 0, x1: Math.min(150, nx * grid.coarse.dx), th0, th1: th0 + Math.min(359, nth * grid.coarse.dth) };
        if (region.x1 !== nx * grid.coarse.dx || region.th1 - th0 !== nth * grid.coarse.dth) return; // span clipped: not this case
        expect(covered(region, grid)).toEqual([]);
      }),
      PROP_RUNS,
    );
  });

  // FINDING F3 (docs/study/core-findings.md): a sector whose θ span is not a multiple of the coarse
  // step leaves a strip at the far edge that no coarse cell covers, so adaptive can never look there
  // while raster does. 210–310° with 15° coarse cells: last coarse row 300°, fine rows at 305° and 310°.
  it.fails("a 100° sector (not a multiple of 15°) still has every fine point inside a coarse cell", () => {
    expect(covered({ x0: 25, x1: 85, th0: 210, th1: 310 }, DEFAULT_GRID)).toEqual([]);
  });
});
