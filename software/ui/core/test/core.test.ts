import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  DEFAULT_LIMITS,
  DEFAULT_PHANTOM,
  DEFAULT_THRESHOLDS,
  DEMO_REGION,
  FULL_REGION,
  compareRuns,
  countRaster,
  detection,
  phantomWith,
  replayAdaptive,
  simulateRun,
  surfaceDistance,
  POCKETS,
  unrollCells,
  cellsOnSurface,
  generateTrials,
} from "../src/index";
import type { ScanConfig } from "../src/types";

const cfg = (mode: "raster" | "adaptive", region = FULL_REGION): ScanConfig => ({
  mode,
  region,
  grid: DEFAULT_GRID,
  limits: DEFAULT_LIMITS,
  thresholds: DEFAULT_THRESHOLDS,
  groundTruth: DEFAULT_PHANTOM.contents,
});

describe("grid", () => {
  it("matches the data-model cell counts", () => {
    expect(countRaster(FULL_REGION)).toBe(31 * 72);
  });
});

describe("adaptive vs raster on the default phantom", () => {
  const raster = simulateRun(cfg("raster"));
  const adaptive = simulateRun(cfg("adaptive"));

  it("uses at least 3x fewer presses", () => {
    expect(raster.presses.length / adaptive.presses.length).toBeGreaterThanOrEqual(3);
  });

  it("finds the same inclusions", () => {
    const c = compareRuns(adaptive, raster);
    expect(c.sameInclusions).toBe(true);
    expect(adaptive.findings.length).toBe(3); // pockets 1, 4 hard; 2 soft
  });

  it("hits every non-normal pocket with no false alarms", () => {
    for (const run of [raster, adaptive]) {
      const d = detection(run)!;
      expect(d.hard).toEqual({ hits: 2, misses: 0, falseAlarms: 0 });
      expect(d.soft).toEqual({ hits: 1, misses: 0, falseAlarms: 0 });
      expect(Math.max(...d.locErrs)).toBeLessThan(5);
    }
  });

  it("does not flag pockets set to normal", () => {
    for (const id of [3, 5] as const) {
      const pk = POCKETS.find((p) => p.id === id)!;
      expect(raster.findings.some((f) => surfaceDistance(f.x, f.theta, pk.x, pk.theta) < 15)).toBe(false);
    }
  });

  it("replaying the raster through the adaptive planner reaches the same findings", () => {
    const replay = replayAdaptive(raster);
    expect(compareRuns(replay, raster).sameInclusions).toBe(true);
    expect(raster.presses.length / replay.presses.length).toBeGreaterThanOrEqual(3);
  });
});

describe("pocket contents are configurable", () => {
  it("a hard pocket set to normal is not flagged", () => {
    const phantom = phantomWith({ 1: "normal" });
    const run = simulateRun({ ...cfg("adaptive"), groundTruth: phantom.contents }, { phantom });
    const pk = POCKETS[0];
    expect(run.findings.some((f) => surfaceDistance(f.x, f.theta, pk.x, pk.theta) < 15)).toBe(false);
    expect(detection(run)!.hard).toEqual({ hits: 1, misses: 0, falseAlarms: 0 });
  });

  it("an empty pocket reads softer than normal", () => {
    const phantom = phantomWith({ 3: "empty" });
    const run = simulateRun({ ...cfg("adaptive"), groundTruth: phantom.contents }, { phantom });
    const pk = POCKETS[2];
    expect(run.findings.some((f) => f.cls === "softer" && surfaceDistance(f.x, f.theta, pk.x, pk.theta) < 15)).toBe(true);
  });
});

describe("demo sector", () => {
  it("is about 90 presses and finds hard + soft", () => {
    const run = simulateRun(cfg("adaptive", DEMO_REGION));
    expect(run.presses.length).toBeGreaterThan(60);
    expect(run.presses.length).toBeLessThan(150);
    expect(run.findings.map((f) => f.cls).sort()).toEqual(["softer", "stiffer"]);
    expect(run.duration_s / 60).toBeLessThan(5);
  });
});

describe("seeded", () => {
  it("is repeatable", () => {
    const a = simulateRun(cfg("adaptive", DEMO_REGION), { seed: 7 });
    const b = simulateRun(cfg("adaptive", DEMO_REGION), { seed: 7 });
    expect(a.presses.map((p) => p.stiffness)).toEqual(b.presses.map((p) => p.stiffness));
  });
});

describe("geometry", () => {
  it("unrolls cells with coarse cells larger than fine", () => {
    const run = simulateRun(cfg("adaptive", DEMO_REGION));
    const cells = unrollCells(run);
    const coarse = cells.find((c) => c.pass === "coarse")!;
    const fine = cells.find((c) => c.pass === "fine")!;
    expect(coarse.x1 - coarse.x0).toBeGreaterThan(fine.x1 - fine.x0);
    expect(cellsOnSurface(cells).length).toBe(cells.length);
  });
});

describe("simulated validation trials (regression: refined coarse cells must not bridge nearby inclusions)", () => {
  const trials = generateTrials().filter((r) => r.mode !== "calib" && r.outcome === "complete");
  it("hit every hard and soft pocket with no false alarms", () => {
    for (const r of trials) {
      const d = detection(r)!;
      expect(d.hard.misses + d.soft.misses, r.name).toBe(0);
      expect(d.hard.falseAlarms + d.soft.falseAlarms, r.name).toBe(0);
    }
  });
  it("adaptive replay of each raster trial finds the same inclusions", () => {
    for (const r of trials.filter((t) => t.mode === "raster")) expect(compareRuns(replayAdaptive(r), r).sameInclusions, r.name).toBe(true);
  });
  it("two adjacent hard pockets stay two findings", () => {
    const phantom = phantomWith({ 2: "hard", 3: "hard" });
    const run = simulateRun({ ...cfg("adaptive"), groundTruth: phantom.contents }, { phantom });
    expect(detection(run)!.hard).toEqual({ hits: 4, misses: 0, falseAlarms: 0 });
  });
});

describe("fitCurve", () => {
  it("matches analyzeSamples' stiffness and reports a tight fit on a simulated press", async () => {
    const { simulatePress, analyzeSamples, curvePoints, fitCurve, DEFAULT_PHANTOM, makeRng } = await import("../src");
    const press = simulatePress(DEFAULT_PHANTOM, 60, 250, 0, { maxDepth: 4, maxForce: 4 }, makeRng(3));
    const a = analyzeSamples(press.samples);
    const fit = fitCurve(curvePoints(press.samples, a.contactDepth))!;
    expect(fit.k).toBeCloseTo(a.stiffness, 2); // curvePoints rounds depth to 1 µm
    expect(fit.d0).toBeGreaterThanOrEqual(1);
    expect(fit.d1).toBeLessThanOrEqual(3);
    expect(fit.r2).toBeGreaterThan(0.95);
  });
});

