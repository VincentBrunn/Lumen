// B1 (task 02b): relative stiffness, the iterative normal reference, and classification.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, DEFAULT_LIMITS, DEFAULT_PHANTOM, DEFAULT_THRESHOLDS, classify, detection, median, normalReference, simulateRun, withRelative } from "../src/index";
import type { Press, StiffClass, Thresholds } from "../src/types";
import { mkPress } from "./helpers";

const rank: Record<StiffClass, number> = { softer: 0, normal: 1, stiffer: 2 };
const presses = (ks: number[]): Press[] => ks.map((k, i) => mkPress(i + 1, 0, 0, "raster", { stiffness: k }));
const thresholdsArb: fc.Arbitrary<Thresholds> = fc.record({
  softer: fc.double({ min: 0.3, max: 0.95, noNaN: true }),
  stiffer: fc.double({ min: 1.05, max: 3, noNaN: true }),
});

describe("classify: thresholds and boundaries", () => {
  it("the boundaries belong to the abnormal classes (≥ stiffer, ≤ softer)", () => {
    expect(classify(1.5)).toBe("stiffer");
    expect(classify(1.4999)).toBe("normal");
    expect(classify(0.7)).toBe("softer");
    expect(classify(0.7001)).toBe("normal");
    expect(classify(1)).toBe("normal");
  });

  it("is monotone in relative stiffness for any thresholds", () => {
    fc.assert(
      fc.property(thresholdsArb, fc.double({ min: 0, max: 10, noNaN: true }), fc.double({ min: 0, max: 10, noNaN: true }), (th, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(rank[classify(lo, th)]).toBeLessThanOrEqual(rank[classify(hi, th)]);
        expect(classify(th.stiffer, th)).toBe("stiffer");
        expect(classify(th.softer, th)).toBe("softer");
      }),
    );
  });

  it("an unreadable press (NaN) is classed normal rather than abnormal", () => {
    expect(classify(NaN)).toBe("normal");
  });
});

describe("median", () => {
  // Review round 2: no test checked `median` against a literal, and the reference tests below use
  // core's own `median` as their oracle, so a wrong even-count rule passed the whole suite.
  it("matches hand-computed values: odd count the middle, even count the mean of the two middles", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([10, 9, 100])).toBe(10);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([1, 10])).toBe(5.5);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNaN();
  });
  it("sorts numerically, not as text", () => {
    expect(median([10, 9, 8, 100, 1000])).toBe(10);
  });
});

describe("normalReference: the iterative median", () => {
  it("an even number of normal cells: the reference is the mean of the two middle ones (hand-computed)", () => {
    // Cells 0.9, 1.0, 1.1, 1.2 and one lump at 3.0. The median of all five is 1.1; the lump is
    // classed stiffer (3.0 ÷ 1.1 = 2.7), and the median of the four normal cells is (1.0 + 1.1) ÷ 2.
    expect(normalReference(presses([1.0, 1.1, 0.9, 1.2, 3.0]))).toBeCloseTo(1.05, 12);
    const out = withRelative(presses([1.0, 1.1, 0.9, 1.2, 3.0]));
    expect(out.map((p) => p.relStiffness)).toEqual([0.9524, 1.0476, 0.8571, 1.1429, 2.8571]);
  });

  /**
   * Normal cells within ±spread of k0, abnormal ones far outside the band relative to any normal cell.
   * Every fraction is uniform on [0, 1] in steps of 1e-3: fc.double is not uniform and draws values
   * near 0 most of the time, which left almost every case with no abnormal cells and no spread
   * (B1 review, 11/24), so the overall median already equalled the answer.
   */
  const unit = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);
  const mixArb = fc
    .record({
      k0: unit.map((u) => 0.2 + 4.8 * u),
      spread: unit.map((u) => 0.15 * u),
      nNormal: fc.integer({ min: 3, max: 120 }),
      stiffFrac: unit,
      abnormalShare: unit.map((u) => 0.98 * u),
      u: fc.array(unit, { minLength: 400, maxLength: 400 }),
    })
    .map(({ k0, spread, nNormal, stiffFrac, abnormalShare, u }) => {
      // Abnormal count strictly below the normal count: a normal majority.
      const nAb = Math.min(nNormal - 1, Math.floor(abnormalShare * nNormal));
      const normal = Array.from({ length: nNormal }, (_, i) => k0 * (1 + spread * (2 * u[i] - 1)));
      const ab = Array.from({ length: nAb }, (_, i) =>
        i < stiffFrac * nAb ? k0 * (2 + 3 * u[200 + i]) : k0 * (0.1 + 0.4 * u[200 + i]),
      );
      return { k0, normal, ab };
    });

  it("with a normal majority, the reference is the median of the normal cells", () => {
    fc.assert(
      fc.property(mixArb, ({ normal, ab }) => {
        expect(normalReference(presses([...normal, ...ab]))).toBeCloseTo(median(normal), 9);
      }),
      { numRuns: 300 },
    );
  });

  it("the mixture generator exercises the iteration: the overall median is usually not the answer", () => {
    // Guards the property above against going vacuous again: in most draws there are abnormal
    // cells and the plain median of all cells differs from the median of the normal cells (measured 226 and 212 of 300).
    const cases = fc.sample(mixArb, { numRuns: 300, seed: 1 });
    const withAbnormal = cases.filter((c) => c.ab.length > 0).length;
    const medianDiffers = cases.filter((c) => Math.abs(median([...c.normal, ...c.ab]) - median(c.normal)) > 1e-6 * c.k0).length;
    expect(withAbnormal).toBeGreaterThan(180);
    expect(medianDiffers).toBeGreaterThan(150);
  });

  it("is a fixed point: one more iteration does not move it (study threshold ranges, any other cells)", () => {
    // Thresholds as swept in the study (stiffer 1.3–1.8, softer 0.6–0.8), normal wall ±15 %,
    // a minority of other cells anywhere, including right at the thresholds.
    const studyTh = fc.record({ softer: fc.double({ min: 0.6, max: 0.8, noNaN: true }), stiffer: fc.double({ min: 1.3, max: 1.8, noNaN: true }) });
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.85, max: 1.15, noNaN: true }), { minLength: 5, maxLength: 150 }),
        fc.array(fc.double({ min: 0.05, max: 6, noNaN: true }), { maxLength: 60 }),
        studyTh,
        (normal, other, th) => {
          if (other.length >= normal.length) return;
          const ks = [...normal, ...other];
          const ref = normalReference(presses(ks), th);
          const again = median(ks.filter((k) => classify(k / ref, th) === "normal"));
          expect(Math.abs(again - ref) / ref).toBeLessThan(1e-9);
        },
      ),
      // endOnFailure: on a failure, report the first counterexample without shrinking. Shrinking two
      // long arrays of doubles here runs for minutes of synchronous work, which vitest's timeout
      // cannot interrupt, so a regression in normalReference would look like a hung `npm test`.
      { numRuns: 500, endOnFailure: true },
    );
  });

  it("scales with the data and ignores order: ref(c·k) = c·ref(k), classes unchanged", () => {
    fc.assert(
      fc.property(mixArb, fc.double({ min: 0.1, max: 10, noNaN: true }), ({ normal, ab }, c) => {
        const ks = [...normal, ...ab];
        const a = withRelative(presses(ks));
        const b = withRelative(presses(ks.map((k) => k * c)));
        const r = withRelative(presses(ks.toReversed()));
        expect(normalReference(presses(ks.map((k) => k * c)))).toBeCloseTo(c * normalReference(presses(ks)), 6);
        expect(b.map((p) => p.cls)).toEqual(a.map((p) => p.cls));
        expect(r.map((p) => p.cls).toReversed()).toEqual(a.map((p) => p.cls));
      }),
    );
  });

  it("ignores presses with no stiffness (NaN) and leaves them normal with no rel", () => {
    const ks = [1, 1.02, 0.98, 2.5, NaN, 1.01];
    expect(normalReference(presses(ks))).toBeCloseTo(median([1, 1.02, 0.98, 1.01]), 9);
    const out = withRelative(presses(ks));
    expect(out[4].cls).toBe("normal");
    expect(out[4].relStiffness).toBeNaN();
    expect(out[3].cls).toBe("stiffer");
  });

  it("handles empty and all-unreadable runs", () => {
    expect(normalReference([])).toBeNaN();
    expect(withRelative([])).toEqual([]);
    const out = withRelative(presses([NaN, NaN]));
    expect(out.every((p) => p.relStiffness === 1 && p.cls === "normal")).toBe(true);
  });

  // FINDING F1 (docs/study/core-findings.md): the reference is a median, so once abnormal cells
  // are the majority it locks onto them. A synthetic 55 % stiffer run calls the normal wall softer.
  it.fails("with 55 % of cells stiffer, the normal wall still reads normal", () => {
    const ks = [...Array(45).fill(1), ...Array(55).fill(3)];
    const out = withRelative(presses(ks));
    expect(out.slice(0, 45).every((p) => p.cls === "normal")).toBe(true);
  });

  // FINDING F1, on the simulator: a tight 20 mm × 30° sector around hard pocket 1 is mostly hard,
  // so the reference becomes the hard value; the lump is missed and raster reports softer corners.
  // One it.fails per mode (review round 2: a single test looping raster then adaptive never
  // reached its adaptive half). Neither flips under "reference from the coarse pass": here 5 of
  // the 9 coarse presses are on the lump too, so this case needs a different fix (a calibration
  // reference, or a robust mode).
  const scan = (mode: "raster" | "adaptive", region: { x0: number; x1: number; th0: number; th1: number }) =>
    simulateRun({ mode, region, grid: DEFAULT_GRID, limits: DEFAULT_LIMITS, thresholds: DEFAULT_THRESHOLDS, groundTruth: DEFAULT_PHANTOM.contents }, { startedAt: "x" });
  const TIGHT = { x0: 30, x1: 50, th0: 275, th1: 305 };
  it.fails("F1: a tight sector over one hard pocket still finds it (raster)", () => {
    const d = detection(scan("raster", TIGHT))!;
    expect(d.hard.hits).toBe(1);
    expect(d.soft.falseAlarms).toBe(0);
  });
  it.fails("F1: a tight sector over one hard pocket still finds it (adaptive)", () => {
    const d = detection(scan("adaptive", TIGHT))!;
    expect(d.hard.hits).toBe(1);
    expect(d.soft.falseAlarms).toBe(0);
  });

  // FINDING F1, the adaptive-only case: the coarse pass keeps a normal majority, but refinement
  // adds presses on and around the lump until abnormal cells are the majority of the whole scan.
  // The reference then flips for the final classification, although the planner flagged the right
  // cells. This is the case "take the reference from the coarse pass" fixes.
  it.fails("F1: with a normal majority in the coarse pass, fine presses on the lump do not flip the reference (synthetic)", () => {
    // Coarse: 8 normal cells (k = 1) and 2 on a lump (k = 3). Fine: 25 on the lump, 5 normal.
    const ps = [
      ...[...Array(8).fill(1), 3, 3].map((k, i) => mkPress(i + 1, 0, 0, "coarse", { stiffness: k })),
      ...[...Array(25).fill(3), ...Array(5).fill(1)].map((k, i) => mkPress(11 + i, 0, 0, "fine", { stiffness: k })),
    ];
    const out = withRelative(ps);
    expect(out.filter((p) => p.stiffness === 1).every((p) => p.cls === "normal")).toBe(true);
  });

  // The same on the simulator: a 30 mm × 60° sector with hard pocket 1 in it, default phantom.
  const SMALL = { x0: 25, x1: 55, th0: 240, th1: 300 };
  it("F1 preconditions (30 mm × 60° sector over pocket 1): raster finds the lump; adaptive's coarse pass has a normal majority, its whole scan does not", () => {
    const dr = detection(scan("raster", SMALL))!;
    expect(dr.hard).toEqual({ hits: 1, misses: 0, falseAlarms: 0 });
    expect(dr.soft.falseAlarms).toBe(0);
    const a = scan("adaptive", SMALL);
    const coarse = a.presses.filter((p) => p.pass === "coarse");
    // "On the lump": at least 1.5× the median coarse stiffness, which is plain wall here.
    const wall = median(coarse.map((p) => p.stiffness));
    const onLump = (ps: Press[]) => ps.filter((p) => p.stiffness / wall >= 1.5).length / ps.length;
    expect(coarse.length).toBe(20);
    expect(onLump(coarse)).toBeLessThan(0.3);
    expect(onLump(a.presses)).toBeGreaterThan(0.5);
  });
  it.fails("F1: a 30 mm × 60° sector over one hard pocket: adaptive still finds it, as raster does", () => {
    const d = detection(scan("adaptive", SMALL))!;
    expect(d.hard.hits).toBe(1);
    expect(d.soft.falseAlarms).toBe(0);
  });
});

describe("withRelative: stored rel and class agree", () => {
  it("relStiffness is stiffness ÷ the reference (to 4 decimals) and cls follows thresholds", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.05, max: 6, noNaN: true }), { minLength: 1, maxLength: 80 }), thresholdsArb, (ks, th) => {
        const ref = normalReference(presses(ks), th);
        for (const p of withRelative(presses(ks), th)) {
          expect(p.relStiffness).toBeCloseTo(p.stiffness / ref, 4);
          expect(p.cls).toBe(classify(p.stiffness / ref, th));
        }
      }),
    );
  });

  // FINDING F5 (docs/study/core-findings.md): cls is decided on the unrounded ratio but relStiffness
  // is stored rounded to 4 decimals, so a cell can show rel 1.5000 and be classed normal. Anything
  // that re-classifies from stored rel (a re-threshold in the study, an export reader) disagrees.
  it.fails("re-classifying a stored press from its relStiffness gives its stored class", () => {
    const out = withRelative(presses([...Array(9).fill(1), 1.49996]));
    for (const p of out) expect(classify(p.relStiffness!), `rel ${p.relStiffness}`).toBe(p.cls);
  });
});
