// B1 (task 02b): detection metrics against ground truth, the 15 mm rule, run comparison and summaries.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_REGION, FULL_REGION, MATCH_RADIUS_MM, POCKETS, VALIDATION_REGION, arcMm, compareRuns, detection, detectionSummary, pocketsInRegion, surfaceDistance, wrapDeg } from "../src/index";
import type { Finding, GroundTruth, PocketContents, PocketId, Region, Run } from "../src/types";

const ALL_NORMAL: GroundTruth = { 1: "normal", 2: "normal", 3: "normal", 4: "normal", 5: "normal" };
const pk = (id: PocketId) => POCKETS.find((p) => p.id === id)!;
const F = (cls: Finding["cls"], x: number, theta: number): Finding => ({ cls, x, theta, extentX: 10, extentTheta: 15, meanRel: cls === "stiffer" ? 2.5 : 0.5, cells: 9 });
const at = (id: PocketId, cls: Finding["cls"], dx = 0) => F(cls, pk(id).x + dx, pk(id).theta);
const det = (findings: Finding[], gt: Partial<GroundTruth>, region: Region = FULL_REGION) => detection({ findings, groundTruth: { ...ALL_NORMAL, ...gt }, region })!;

describe("detection: hits, misses and false alarms", () => {
  it("a correct finding on every non-normal pocket: all hits, no false alarms", () => {
    const d = det([at(1, "stiffer"), at(2, "softer"), at(4, "stiffer")], { 1: "hard", 2: "soft", 4: "hard" });
    expect(d.hard).toEqual({ hits: 2, misses: 0, falseAlarms: 0 });
    expect(d.soft).toEqual({ hits: 1, misses: 0, falseAlarms: 0 });
    expect(d.locErrs).toEqual([0, 0, 0]);
    expect(d.perPocket.map((p) => p.outcome)).toEqual(["hit", "hit", "correct-normal", "hit", "correct-normal"]);
  });

  it("an empty pocket is scored as a softer-than-normal target", () => {
    expect(det([at(3, "softer")], { 3: "empty" }).soft).toEqual({ hits: 1, misses: 0, falseAlarms: 0 });
    expect(det([], { 3: "empty" }).soft).toEqual({ hits: 0, misses: 1, falseAlarms: 0 });
  });

  it("the wrong class next to a pocket is a miss for the pocket and a false alarm in the other class", () => {
    const d = det([at(1, "softer")], { 1: "hard" });
    expect(d.hard).toEqual({ hits: 0, misses: 1, falseAlarms: 0 });
    expect(d.soft).toEqual({ hits: 0, misses: 0, falseAlarms: 1 });
  });

  it("a finding next to a normal pocket is a false alarm, per pocket and in its class", () => {
    const d = det([at(3, "stiffer")], {});
    expect(d.perPocket.find((p) => p.id === 3)!.outcome).toBe("false-alarm");
    expect(d.hard.falseAlarms).toBe(1);
  });

  it("two findings on one pocket: the nearer is the hit, the other a false alarm", () => {
    const d = det([at(1, "stiffer", 6), at(1, "stiffer", -2)], { 1: "hard" });
    expect(d.hard).toEqual({ hits: 1, misses: 0, falseAlarms: 1 });
    expect(d.locErrs).toEqual([2]);
  });

  it("pockets outside the region are not scored; a finding there is a false alarm", () => {
    expect(pocketsInRegion(DEMO_REGION).map((p) => p.id)).toEqual([1, 2, 3]);
    const d = det([at(4, "stiffer")], { 4: "hard" }, DEMO_REGION);
    expect(d.hard).toEqual({ hits: 0, misses: 0, falseAlarms: 1 });
    expect(d.perPocket.map((p) => p.id)).toEqual([1, 2, 3]);
  });

  it("no ground truth: nothing to score", () => {
    expect(detection({ findings: [], region: FULL_REGION })).toBeNull();
  });
});

describe("detection: the 15 mm rule", () => {
  it("MATCH_RADIUS_MM is 15", () => expect(MATCH_RADIUS_MM).toBe(15));

  it.each([
    ["along x", 14.99, true],
    ["along x", 15, true],
    ["along x", 15.01, false],
  ] as const)("%s at %s mm: hit = %s", (_, dist, hit) => {
    const d = det([F("stiffer", pk(1).x + dist, pk(1).theta)], { 1: "hard" });
    expect(d.hard.hits).toBe(hit ? 1 : 0);
    expect(d.hard.misses + d.hard.falseAlarms).toBe(hit ? 0 : 2);
  });

  it("distance is measured on the wall surface (arc length at r = 38.45 mm), not in degrees", () => {
    // 15 mm of arc at r = 38.45 mm is 22.35°: a finding 22° around the tube is a hit, 23° is not.
    // Literal angles (review round 2): the first version derived the angle from core's own arcMm,
    // so it pinned neither the radius nor the arc formula.
    expect(arcMm(22.35)).toBeGreaterThan(14.99);
    expect(arcMm(22.35)).toBeLessThan(15.01);
    expect(det([F("stiffer", pk(1).x, pk(1).theta + 22)], { 1: "hard" }).hard.hits).toBe(1);
    expect(det([F("stiffer", pk(1).x, pk(1).theta + 23)], { 1: "hard" }).hard.hits).toBe(0);
    expect(det([F("stiffer", pk(1).x, pk(1).theta - 22)], { 1: "hard" }).hard.hits).toBe(1);
    expect(det([F("stiffer", pk(1).x, pk(1).theta - 23)], { 1: "hard" }).hard.hits).toBe(0);
  });

  it("surfaceDistance, which the 15 mm rule uses, is the short way across θ = 0/360 (359° to 1° is 2° of arc)", () => {
    // This checks the distance function only, not detection: POCKETS has no pocket near 0°, so
    // detection itself cannot be exercised across the seam without editing core.
    expect(surfaceDistance(50, 359, 50, 1)).toBeCloseTo(arcMm(2), 9);
    expect(surfaceDistance(50, 1, 50, 359)).toBeCloseTo(arcMm(2), 9);
  });
});

describe("detection: accounting properties", () => {
  const kindArb = fc.constantFrom<PocketContents>("hard", "soft", "normal", "empty");
  const gtArb = fc.tuple(kindArb, kindArb, kindArb, kindArb, kindArb).map(([a, b, c, d, e]) => ({ 1: a, 2: b, 3: c, 4: d, 5: e }) as GroundTruth);
  const clsArb = fc.constantFrom<Finding["cls"]>("stiffer", "softer");
  /** Uniform on [0, 1] in steps of 1e-4 (fc.double is not uniform: it favours values near 0). */
  const unit = fc.integer({ min: 0, max: 10_000 }).map((n) => n / 10_000);
  // Most findings sit near a pocket, 0–25 mm from its centre in any direction, so both sides of
  // the 15 mm rule occur often; the rest are anywhere on the wall.
  const nearArb = fc.record({ cls: clsArb, id: fc.constantFrom<PocketId>(1, 2, 3, 4, 5), r: unit, dir: unit }).map(({ cls, id, r, dir }) => {
    const p = pk(id);
    const a = 2 * Math.PI * dir;
    return F(cls, p.x + 25 * r * Math.cos(a), wrapDeg(p.theta + (25 * r * Math.sin(a)) / arcMm(1)));
  });
  const anywhereArb = fc.record({ cls: clsArb, x: unit, theta: unit }).map((f) => F(f.cls, 150 * f.x, wrapDeg(360 * f.theta)));
  const findingArb = fc.oneof({ arbitrary: nearArb, weight: 3 }, { arbitrary: anywhereArb, weight: 1 });
  const regionArb = fc.constantFrom(FULL_REGION, VALIDATION_REGION, DEMO_REGION);

  it("hits + misses = targets of that class in the region; every finding is a hit or a false alarm", () => {
    fc.assert(
      fc.property(gtArb, fc.array(findingArb, { maxLength: 12 }), regionArb, (gt, findings, region) => {
        const d = detection({ findings, groundTruth: gt, region })!;
        const inR = pocketsInRegion(region);
        const hard = inR.filter((p) => gt[p.id] === "hard").length;
        const soft = inR.filter((p) => gt[p.id] === "soft" || gt[p.id] === "empty").length;
        expect(d.hard.hits + d.hard.misses).toBe(hard);
        expect(d.soft.hits + d.soft.misses).toBe(soft);
        expect(d.hard.hits + d.soft.hits + d.hard.falseAlarms + d.soft.falseAlarms).toBe(findings.length);
        expect(d.locErrs.length).toBe(d.hard.hits + d.soft.hits);
        for (const e of d.locErrs) expect(e).toBeLessThanOrEqual(MATCH_RADIUS_MM);
        expect(d.perPocket.length).toBe(inR.length);
        // Oracle: a target pocket is a hit exactly when a finding of its class lies within 15 mm,
        // and its location error is the distance to the nearest such finding. (Pockets are more
        // than 30 mm apart, so no finding can be within 15 mm of two of them.)
        const oracleErrs: number[] = [];
        for (const p of inR) {
          const want = gt[p.id] === "hard" ? "stiffer" : gt[p.id] === "soft" || gt[p.id] === "empty" ? "softer" : null;
          if (!want) continue;
          const ds = findings.filter((f) => f.cls === want).map((f) => surfaceDistance(f.x, f.theta, p.x, p.theta)).filter((s) => s <= MATCH_RADIUS_MM);
          expect(d.perPocket.find((q) => q.id === p.id)!.outcome).toBe(ds.length ? "hit" : "miss");
          if (ds.length) oracleErrs.push(Math.min(...ds));
        }
        expect(d.locErrs.toSorted((a, b) => a - b)).toEqual(oracleErrs.toSorted((a, b) => a - b));
      }),
      { numRuns: 300 },
    );
  });

  it("the accounting property's generator produces hits, misses and false alarms of both classes", () => {
    // Guards the property above against going vacuous again (B1 review, 11/24: the old generator
    // never placed a finding within 15 mm of a pocket). Measured over 300 draws: 61 with a stiffer
    // hit, 116 with a softer hit, 270 with a false alarm; 233 findings 10–15 mm and 273 findings
    // 15–20 mm from the nearest pocket. Floors are set below those counts.
    const cases = fc.sample(fc.tuple(gtArb, fc.array(findingArb, { maxLength: 12 }), regionArb), { numRuns: 300, seed: 1 });
    let hardHits = 0;
    let softHits = 0;
    let fas = 0;
    let inside = 0;
    let outsideNear = 0;
    for (const [gt, findings, region] of cases) {
      const d = detection({ findings, groundTruth: gt, region })!;
      if (d.hard.hits) hardHits++;
      if (d.soft.hits) softHits++;
      if (d.hard.falseAlarms + d.soft.falseAlarms) fas++;
      for (const f of findings) {
        const s = Math.min(...POCKETS.map((p) => surfaceDistance(f.x, f.theta, p.x, p.theta)));
        if (s > 10 && s <= 15) inside++;
        if (s > 15 && s <= 20) outsideNear++;
      }
    }
    expect(hardHits).toBeGreaterThan(40);
    expect(softHits).toBeGreaterThan(80);
    expect(fas).toBeGreaterThan(200);
    expect(inside).toBeGreaterThan(150);
    expect(outsideNear).toBeGreaterThan(150);
  });
});

const run = (mode: Run["mode"], findings: Finding[], o: Partial<Run> = {}): Run => ({
  id: `${mode}-${findings.length}`,
  name: mode,
  startedAt: "2026-11-24T00:00:00.000Z",
  mode,
  region: FULL_REGION,
  grid: { coarse: { dx: 10, dth: 15 }, fine: { dx: 5, dth: 5 } },
  limits: { maxDepth: 4, maxForce: 4 },
  presses: [],
  findings,
  duration_s: 600,
  groundTruth: { ...ALL_NORMAL, 1: "hard", 2: "soft" },
  source: "simulator",
  outcome: "complete",
  ...o,
});

describe("compareRuns: same inclusions", () => {
  it("is symmetric in which findings are unmatched, and a run matches itself", () => {
    const findingArb = fc.record({ cls: fc.constantFrom<Finding["cls"]>("stiffer", "softer"), x: fc.integer({ min: 0, max: 150 }), theta: fc.integer({ min: 0, max: 359 }) }).map((f) => F(f.cls, f.x, f.theta));
    fc.assert(
      fc.property(fc.array(findingArb, { maxLength: 8 }), fc.array(findingArb, { maxLength: 8 }), (a, b) => {
        const ab = compareRuns(run("adaptive", a), run("raster", b));
        const ba = compareRuns(run("adaptive", b), run("raster", a));
        expect(ab.sameInclusions).toBe(ba.sameInclusions);
        expect(ab.onlyRaster).toEqual(ba.onlyAdaptive);
        expect(compareRuns(run("adaptive", a), run("raster", a)).sameInclusions).toBe(true);
      }),
    );
  });

  it("a finding 16 mm away or of the other class is not the same inclusion", () => {
    expect(compareRuns(run("adaptive", [at(1, "stiffer", 16)]), run("raster", [at(1, "stiffer")])).sameInclusions).toBe(false);
    expect(compareRuns(run("adaptive", [at(1, "softer")]), run("raster", [at(1, "stiffer")])).sameInclusions).toBe(false);
    expect(compareRuns(run("adaptive", [at(1, "stiffer", 14)]), run("raster", [at(1, "stiffer")])).sameInclusions).toBe(true);
  });

  it("matched counts the raster findings that adaptive also has; the rest are listed per mode", () => {
    const c = compareRuns(run("adaptive", [at(1, "stiffer"), at(2, "softer"), at(5, "softer")]), run("raster", [at(1, "stiffer", 4), at(2, "softer"), at(4, "stiffer")]));
    expect(c.matched).toBe(2);
    expect(c.onlyRaster).toEqual([at(4, "stiffer")]);
    expect(c.onlyAdaptive).toEqual([at(5, "softer")]);
    expect(c.sameInclusions).toBe(false);
    expect(compareRuns(run("adaptive", []), run("raster", [])).matched).toBe(0);
  });

  it("reports the press and time ratios as raster ÷ adaptive", () => {
    const presses = (n: number) => Array.from({ length: n }, () => ({}) as Run["presses"][number]);
    const c = compareRuns(run("adaptive", [], { presses: presses(100), duration_s: 200 }), run("raster", [], { presses: presses(400), duration_s: 1000 }));
    expect(c.ratio).toBe(4);
    expect(c.timeRatio).toBe(5);
  });
});

describe("detectionSummary", () => {
  const presses = (n: number) => Array.from({ length: n }, () => ({}) as Run["presses"][number]);

  it("scores only completed scans", () => {
    const runs = [
      run("adaptive", [at(1, "stiffer"), at(2, "softer")], { presses: presses(100) }),
      run("adaptive", [], { presses: presses(50), outcome: "stopped" }), // would be two misses if scored
      run("raster", [at(1, "stiffer")], { presses: presses(400) }),
      run("calib", [], { presses: presses(30) }),
    ];
    const s = detectionSummary(runs);
    expect(s.runs).toBe(2);
    expect(s.hard).toMatchObject({ hits: 2, misses: 0, rate: 1 });
    expect(s.soft).toMatchObject({ hits: 1, misses: 1, rate: 0.5 });
    expect(s.raster).toMatchObject({ runs: 1, meanPresses: 400 });
  });

  it("meanLocErr is the mean distance of the hits to their pockets, over completed scans", () => {
    // Hits 6 mm and 2 mm from their pockets in one scan, 1 mm in another: mean 3 mm.
    const s = detectionSummary([
      run("adaptive", [at(1, "stiffer", 6), at(2, "softer", -2)], { presses: presses(100) }),
      run("raster", [at(1, "stiffer", 1)], { presses: presses(400) }),
      run("adaptive", [at(1, "stiffer", 12)], { presses: presses(20), outcome: "stopped" }), // not scored
    ]);
    expect(s.meanLocErr).toBeCloseTo(3, 9);
    expect(detectionSummary([run("raster", [], { presses: presses(400) })]).meanLocErr).toBeNaN();
  });

  it("mean presses per mode over completed scans only: 100 and 200 presses give 150; calibration and failed runs are left out", () => {
    const s = detectionSummary([
      run("adaptive", [], { presses: presses(100) }),
      run("adaptive", [], { presses: presses(200) }),
      run("adaptive", [], { presses: presses(7), outcome: "error" }),
      run("calib", [], { presses: presses(30) }),
      run("raster", [], { presses: presses(400), duration_s: 600 }),
    ]);
    expect(s.adaptive).toMatchObject({ runs: 2, meanPresses: 150 });
    expect(s.raster).toMatchObject({ runs: 1, meanPresses: 400, meanMinutes: 10 });
  });

  // FINDING F12 (docs/study/core-findings.md): detection is scored on completed scans only, but the
  // per-mode mean presses and minutes also take in scans stopped early (only "error" is left out).
  // The app's Trials tile "Adaptive vs raster: N× fewer" is raster.meanPresses ÷ adaptive.meanPresses,
  // so one adaptive scan stopped after a few presses inflates the headline ratio, and one stopped
  // raster scan deflates it.
  it.fails("F12: a scan stopped early does not enter the mean presses behind the adaptive-vs-raster ratio", () => {
    const s = detectionSummary([
      run("adaptive", [at(1, "stiffer")], { presses: presses(100) }),
      run("adaptive", [], { presses: presses(10), outcome: "stopped" }),
      run("raster", [at(1, "stiffer")], { presses: presses(400) }),
    ]);
    expect(s.adaptive.meanPresses).toBe(100); // today 55, so the tile reads 7.3× instead of 4×
  });
});
