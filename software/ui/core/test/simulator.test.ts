// B1 (task 02b): simulator determinism. Same seed → identical run; different seeds differ.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  DEFAULT_LIMITS,
  DEFAULT_PHANTOM,
  DEFAULT_THRESHOLDS,
  DEMO_REGION,
  POCKETS,
  hash01,
  makeRng,
  phantomWith,
  replayAdaptive,
  simulateRun,
  surfaceDistance,
  trueRelStiffness,
} from "../src/index";
import type { GroundTruth, PhantomConfig, PocketContents, Run, ScanConfig } from "../src/types";

const cfg = (mode: ScanConfig["mode"], gt: GroundTruth = DEFAULT_PHANTOM.contents): ScanConfig => ({
  mode,
  region: DEMO_REGION,
  grid: DEFAULT_GRID,
  limits: DEFAULT_LIMITS,
  thresholds: DEFAULT_THRESHOLDS,
  groundTruth: gt,
});
/** Everything in a run except its random id. */
const body = ({ id: _id, ...rest }: Run) => rest;
const kindArb = fc.constantFrom<PocketContents>("hard", "soft", "normal", "empty");
const gtArb = fc.tuple(kindArb, kindArb, kindArb, kindArb, kindArb).map(([a, b, c, d, e]) => ({ 1: a, 2: b, 3: c, 4: d, 5: e }) as GroundTruth);

describe("simulator: seeded and repeatable", () => {
  it("same seed and phantom → byte-identical run (apart from the run id)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), gtArb, fc.constantFrom<ScanConfig["mode"]>("adaptive", "raster"), (seed, gt, mode) => {
        const phantom = phantomWith(gt, { ...DEFAULT_PHANTOM, seed });
        const a = simulateRun(cfg(mode, gt), { phantom, seed, startedAt: "2026-11-24T00:00:00.000Z" });
        const b = simulateRun(cfg(mode, gt), { phantom, seed, startedAt: "2026-11-24T00:00:00.000Z" });
        expect(JSON.stringify(body(b))).toBe(JSON.stringify(body(a)));
      }),
      { numRuns: 15 },
    );
  }, 60_000); // 30 full simulated runs, ~0.4 s alone: explicit timeout so machine load can't trip the 5 s default

  it("different seeds give different readings", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.integer({ min: 1, max: 1000 }), (s, d) => {
        const a = simulateRun(cfg("adaptive"), { seed: s, startedAt: "x" });
        const b = simulateRun(cfg("adaptive"), { seed: s + d, startedAt: "x" });
        expect(b.presses.map((p) => p.stiffness)).not.toEqual(a.presses.map((p) => p.stiffness));
      }),
      { numRuns: 15 },
    );
  });

  it("different phantom seeds give a different wall (spatial spread), the same seed the same wall", () => {
    // Only points outside every pocket's footprint (radius + 5 mm falloff), so the wall there is
    // 1 + spread · field and nothing else: a normal plug's seeded target can't stand in for the spread.
    const pts: (readonly [number, number])[] = [];
    for (let x = 0; x <= 150; x += 7) for (let th = 0; th < 360; th += 13) {
      if (POCKETS.every((pk) => surfaceDistance(x, th, pk.x, pk.theta) > pk.diameter / 2 + 5 + 1e-6)) pts.push([x, th] as const);
    }
    expect(pts.length).toBeGreaterThan(400);
    const wall = (seed: number, o: Partial<PhantomConfig> = {}) =>
      pts.map(([x, th]) => trueRelStiffness({ ...DEFAULT_PHANTOM, seed, ...o }, x, th));
    // Control: with no spread these points are exactly normal wall for any seed.
    expect(wall(1, { spread: 0 }).every((v) => v === 1)).toBe(true);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.integer({ min: 1, max: 1000 }), (s, d) => {
        const a = wall(s);
        expect(wall(s)).toEqual(a);
        const b = wall(s + d);
        // Almost every point moves (the field is continuous; an exact tie is a measure-zero event).
        const differ = a.filter((v, i) => v !== b[i]).length;
        expect(differ / a.length).toBeGreaterThan(0.95);
        // And by about the documented spread, not a rounding error: RMS difference ≈ spread · √2 · (field sd).
        const rms = Math.sqrt(a.reduce((acc, v, i) => acc + (v - b[i]) ** 2, 0) / a.length);
        expect(rms).toBeGreaterThan(0.25 * DEFAULT_PHANTOM.spread);
      }),
      { numRuns: 30 },
    );
  });

  it("the rng and the hash are pure functions of their seed", () => {
    fc.assert(
      fc.property(fc.integer(), fc.array(fc.integer(), { maxLength: 4 }), (seed, ints) => {
        const a = makeRng(seed);
        const b = makeRng(seed);
        for (let i = 0; i < 20; i++) expect(b.normal()).toBe(a.normal());
        expect(hash01(...ints)).toBe(hash01(...ints));
        const u = hash01(...ints);
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThan(1);
      }),
    );
  });

  it("replaying a raster through the adaptive planner is deterministic too", () => {
    const r = simulateRun(cfg("raster"), { seed: 3, startedAt: "x" });
    expect(body(replayAdaptive(r)).presses).toEqual(body(replayAdaptive(r)).presses);
  });

  it("the seed is the only source of variation: runs depend on nothing else in the environment", () => {
    // Two runs separated by unrelated Math.random() use and time are still identical.
    const a = simulateRun(cfg("adaptive"), { seed: 11, startedAt: "x" });
    for (let i = 0; i < 1000; i++) Math.random();
    const b = simulateRun(cfg("adaptive"), { seed: 11, startedAt: "x" });
    expect(JSON.stringify(body(b))).toBe(JSON.stringify(body(a)));
  });
});
