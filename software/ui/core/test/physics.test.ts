// B1 (task 02b): one press. Stiffness fit, contact detection, limits and the fit window.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONTACT_THRESHOLD_N, DEFAULT_PHANTOM, analyzeSamples, curvePoints, fitCurve, forceAt, lsqSlope, makeRng, simulatePress } from "../src/index";
import type { PhantomConfig, Sample } from "../src/types";
import { linearSamples } from "./helpers";

/** A noise-free, featureless wall (rel = 1 everywhere) so k is exactly kNormal. */
const flat = (o: Partial<PhantomConfig> = {}): PhantomConfig => ({ ...DEFAULT_PHANTOM, noise: 0, forceNoise: 0, spread: 0, driftPer100: 0, ...o });
/** A wall spot far from every pocket. */
const AWAY = { x: 0, theta: 90 };
/** Inverse of the force model: depth past contact for a noise-free force. */
const depthFor = (k: number, f: number) => (-1 + Math.sqrt(1 + (0.6 * f) / k)) / 0.3;
/** Contact as documented: the sample before the first one above the contact threshold. */
const fallbackContact = (s: Sample[]) => s[Math.max(0, s.findIndex((q) => q.f > CONTACT_THRESHOLD_N) - 1)].d;
/** Least-squares slope over depth past contact ≥ `bound` × max depth (the fallback window, for a chosen bound). */
function fallbackSlope(s: Sample[], bound: number) {
  const c = fallbackContact(s);
  const past = s.filter((q) => q.d - c > 0).map((q) => ({ p: q.d - c, f: q.f }));
  const max = s.at(-1)!.d - c;
  const win = past.filter((q) => q.p >= bound * max);
  return lsqSlope(win.map((q) => q.p), win.map((q) => q.f));
}

describe("physics: least squares", () => {
  it("lsqSlope recovers any exact line and is NaN for fewer than two distinct x", () => {
    fc.assert(
      fc.property(fc.double({ min: -10, max: 10, noNaN: true }), fc.double({ min: -5, max: 5, noNaN: true }), fc.integer({ min: 2, max: 50 }), (m, b, n) => {
        const xs = Array.from({ length: n }, (_, i) => i * 0.1);
        expect(lsqSlope(xs, xs.map((x) => m * x + b))).toBeCloseTo(m, 6);
      }),
    );
    expect(lsqSlope([1], [2])).toBeNaN();
    expect(lsqSlope([1, 1, 1], [1, 2, 3])).toBeNaN();
  });
});

describe("physics: analyzeSamples recovers a known slope", () => {
  const caseArb = fc.record({
    k: fc.double({ min: 0.1, max: 5, noNaN: true }),
    gap: fc.double({ min: 0.5, max: 2, noNaN: true }),
    maxDepth: fc.double({ min: 3.6, max: 6, noNaN: true }),
    seed: fc.integer({ min: 1, max: 1e6 }),
  });

  it("exactly on a noise-free linear wall, wherever contact is detected", () => {
    fc.assert(
      fc.property(caseArb, ({ k, gap, maxDepth }) => {
        const a = analyzeSamples(linearSamples({ k, gap, maxDepth }));
        expect(Math.abs(a.stiffness - k) / k).toBeLessThan(2e-3);
      }),
    );
  });

  it.each([0.0025, 0.005, 0.01])("within 5 standard errors with force noise σ = %s N (≤ the documented 0.01 N)", (sigma) => {
    fc.assert(
      fc.property(caseArb, ({ k, gap, maxDepth, seed }) => {
        const a = analyzeSamples(linearSamples({ k, gap, maxDepth, sigma, seed }));
        // Window 1–3 mm at 0.0625 mm/sample: n ≈ 33, sd(p) ≈ 0.59 mm, so SE(k) ≈ σ / 3.4.
        expect(Math.abs(a.stiffness - k)).toBeLessThan((5 * sigma) / 3.4 + 0.002 * k);
      }),
      { numRuns: 200 },
    );
  });

  it("uses only the 1–3 mm window when it has ≥ 4 samples (slopes outside it are ignored)", () => {
    const s = linearSamples({ k: 1, gap: 1.2, maxDepth: 5, k0: 3, lowAt: 0.9, k2: 0.2, kinkAt: 3.1 });
    // Contact is detected on the steep k0 part, so p is measured from the true gap to within a sample.
    expect(analyzeSamples(s).stiffness).toBeCloseTo(1, 1);
  });

  it("falls back to p ≥ 25 % of max depth when the press stops before 1 mm (force limit on a hard spot)", () => {
    // A wall whose slope changes below and above the 25 % mark (k0 = 1 to 0.2 mm, k = 4 to 0.5 mm,
    // k2 = 1.5 beyond), so the slope fitted depends on exactly where the window starts.
    const s = linearSamples({ k: 4, gap: 1, maxDepth: 0.8, k0: 1, lowAt: 0.2, k2: 1.5, kinkAt: 0.5 });
    const a = analyzeSamples(s);
    expect(a.maxDepth).toBeLessThan(1);
    const at = (bound: number) => fallbackSlope(s, bound);
    expect(+fallbackContact(s).toFixed(3)).toBe(a.contactDepth);
    expect(a.stiffness).toBeCloseTo(at(0.25), 9);
    // The check can tell the documented bound from nearby ones: each moves k by > 5 %.
    for (const other of [0, 0.1, 0.4, 0.5]) expect(Math.abs(at(other) - at(0.25)) / at(0.25)).toBeGreaterThan(0.05);
  });

  it("fitCurve uses the same ≥ 25 % fallback window as analyzeSamples on short presses (max depth < 1 mm)", () => {
    const shortArb = fc.record({
      k: fc.double({ min: 0.5, max: 5, noNaN: true }),
      gap: fc.double({ min: 0.5, max: 2, noNaN: true }),
      maxDepth: fc.double({ min: 0.4, max: 0.95, noNaN: true }),
      k0: fc.double({ min: 0.2, max: 3, noNaN: true }),
      low: fc.double({ min: 0.1, max: 0.4, noNaN: true }),
      k2: fc.double({ min: 0.2, max: 3, noNaN: true }),
      kink: fc.double({ min: 0.45, max: 0.8, noNaN: true }),
      sigma: fc.constantFrom(0, 0.005),
      seed: fc.integer({ min: 1, max: 1e6 }),
    });
    fc.assert(
      fc.property(shortArb, ({ k, gap, maxDepth, k0, low, k2, kink, sigma, seed }) => {
        const s = linearSamples({ k, gap, maxDepth, k0, lowAt: low * maxDepth, k2, kinkAt: kink * maxDepth, sigma, seed });
        const a = analyzeSamples(s);
        const pts = curvePoints(s, a.contactDepth);
        const past = pts.filter((q) => q.p > 0);
        // Precondition the generator guarantees: the 1–3 mm window is too thin, so the fallback is in use.
        expect(past.filter((q) => q.p >= 1 && q.p <= 3).length).toBeLessThan(4);
        const maxP = Math.max(...past.map((q) => q.p));
        // A sample within 2 µm of the 25 % mark can fall on either side of it (F10: fitCurve gets p
        // rounded to 1 µm, analyzeSamples doesn't). That tie is its own it.fails below.
        fc.pre(past.every((q) => Math.abs(q.p - 0.25 * maxP) > 2e-3));
        const win = past.filter((q) => q.p >= 0.25 * maxP);
        const f = fitCurve(pts)!;
        expect(f).not.toBeNull();
        expect(f.d0).toBe(Math.min(...win.map((q) => q.p)));
        expect(f.d1).toBe(maxP);
        expect(f.n).toBe(win.length);
        // curvePoints rounds p to 1 µm; over a window only ~0.1–0.7 mm wide that moves k by up to
        // ~0.3 %, so k agrees to 1 % (the window itself is pinned exactly by d0, d1 and n above).
        expect(Math.abs(f.k - a.stiffness)).toBeLessThanOrEqual(0.01 * Math.abs(a.stiffness) + 1e-3);
      }),
      { numRuns: 200 },
    );
  });

  it("returns NaN, not a number, when there is too little to fit", () => {
    expect(analyzeSamples([])).toEqual({ contactDepth: 0, maxDepth: 0, stiffness: NaN });
    // Never reaches the contact threshold: contact = last depth, nothing past it.
    const air = linearSamples({ k: 0, gap: 1, maxDepth: 4 });
    const a = analyzeSamples(air);
    expect(a.maxDepth).toBe(0);
    expect(a.stiffness).toBeNaN();
    // One sample past contact.
    expect(analyzeSamples([{ t: 0, d: 0, f: 0 }, { t: 12, d: 0.1, f: 1 }]).stiffness).toBeNaN();
  });

  it("treats an already-loaded first sample as contact at the first depth", () => {
    const s = linearSamples({ k: 1, gap: 0, maxDepth: 4 }).slice(2); // starts in contact
    const a = analyzeSamples(s);
    expect(a.contactDepth).toBe(+s[0].d.toFixed(3)); // reported to 1 µm
    expect(a.stiffness).toBeCloseTo(1, 2);
  });

  // Scope: synthetic walls whose loaded part is one straight line. On a straight line a sample
  // gained or lost at a window edge does not change the slope, so this does NOT show that the
  // force-curve readout equals the map's k on real presses. On the simulator's curved force law
  // the two differ on about a quarter of ordinary presses: finding F10, the `it.fails` tests below.
  it("fitCurve on curvePoints agrees with analyzeSamples on straight-line synthetic walls (not the simulator path: see F10)", () => {
    fc.assert(
      fc.property(caseArb, fc.constantFrom(0, 0.005, 0.01), ({ k, gap, maxDepth, seed }, sigma) => {
        const s = linearSamples({ k, gap, maxDepth, sigma, seed });
        const a = analyzeSamples(s);
        const f = fitCurve(curvePoints(s, a.contactDepth))!;
        expect(f).not.toBeNull();
        expect(f.k).toBeCloseTo(a.stiffness, 2);
        expect(f.n).toBeGreaterThanOrEqual(4);
      }),
      { numRuns: 100 },
    );
    expect(fitCurve([{ p: 1, f: 1 }])).toBeNull();
  });

  // FINDING F10 (docs/study/core-findings.md): fitCurve runs on curvePoints (p rounded to 1 µm from
  // a contact rounded to 1 µm), analyzeSamples on raw float differences. The simulator steps
  // 0.0625 mm while pressing, so on most presses a sample lands on the 1 mm or 3 mm window edge
  // (and on short presses on the 25 % mark). Two things then put it in one fit and not the other:
  //   1. a float tie: the map's raw 0.9999999999999998 is dropped, the readout's rounded 1.000 kept;
  //   2. contact rounding (the larger cause, review round 2): the approach step is 0.075 mm, so the
  //      raw contact often ends in half a micrometre (x.xxx5); curvePoints rounds it to 1 µm,
  //      which moves every p by 0.5 µm, far more than any float-tie tolerance.
  // So the two fit different windows and the force-curve readout's k differs from the map's.
  // A tolerance on the bounds fixes only cause 1 (553 → 420 of 2,232 presses still differ);
  // fitting both on the same rounded points fixes both (→ 0).
  //
  // Each case has a plain test that pins its preconditions (an `it.fails` passes on any throw, so
  // a precondition inside it would hide a simulator change) and an `it.fails` for the bug itself.
  const kDiff = (samples: Sample[]) => {
    const a = analyzeSamples(samples);
    const f = fitCurve(curvePoints(samples, a.contactDepth))!;
    return { a, f, rel: Math.abs(f.k - a.stiffness) / a.stiffness };
  };
  /** Samples whose raw float depth past contact lies in [lo, hi]: the window analyzeSamples sees. */
  const rawWindow = (samples: Sample[], lo: number, hi: number) => {
    const c = fallbackContact(samples);
    return samples.filter((q) => q.d - c >= lo && q.d - c <= hi).length;
  };
  const DOC_LIMITS = { maxDepth: 4, maxForce: 4 };
  const docWallPresses = () => Array.from({ length: 200 }, (_, i) => simulatePress(DEFAULT_PHANTOM, AWAY.x, AWAY.theta, 0, DOC_LIMITS, makeRng(i + 1)).samples);
  const shortPress = () => simulatePress({ ...DEFAULT_PHANTOM, kNormal: 5.2 }, AWAY.x, AWAY.theta, 0, DOC_LIMITS, makeRng(353)).samples;
  const stiffPress = () => simulatePress({ ...DEFAULT_PHANTOM, kNormal: 2.9 }, AWAY.x, AWAY.theta, 0, DOC_LIMITS, makeRng(10)).samples;

  it("F10 preconditions: the three cases are what the it.fails tests below say they are", () => {
    // Documented normal wall: every press reaches full depth, so the 1–3 mm window is in use.
    for (const s of docWallPresses()) expect(analyzeSamples(s).maxDepth).toBeGreaterThan(3);
    // Short press: force-limited at 0.75 mm, so the 25 % fallback is in use and 3 steps sit on it.
    expect(analyzeSamples(shortPress()).maxDepth).toBe(0.75);
    // Stiff press: 3 raw samples in 1–3 mm (below the 4 the window needs), 4 after rounding.
    const stiff = stiffPress();
    expect(rawWindow(stiff, 1, 3)).toBe(3);
    expect(fitCurve(curvePoints(stiff, analyzeSamples(stiff).contactDepth))!.n).toBe(4);
  });

  it.fails("F10: on the documented normal wall (k 0.6 N/mm, default noise) the readout's k is within 0.5 % of the map's on every press", () => {
    // 200 presses on plain wall, rng 1–200. Today about a quarter differ by more than 0.5 %.
    const over = docWallPresses().filter((s) => kDiff(s).rel > 0.005).length;
    expect(over).toBe(0);
  });

  it.fails("F10: fitCurve's k matches analyzeSamples' when a sample sits exactly on the 25 % edge (k 5.2 N/mm, rng 353)", () => {
    expect(kDiff(shortPress()).rel).toBeLessThan(0.005);
  });

  it.fails("F10: fitCurve and analyzeSamples choose the same window when 1–3 mm holds 3 raw samples (k 2.9 N/mm, rng 10)", () => {
    // The map falls back to p ≥ 25 % of max depth; the readout fits the 1–3 mm window. k differs by about 9 %.
    expect(kDiff(stiffPress()).rel).toBeLessThan(0.005);
  });

  // FINDING F6 (docs/study/core-findings.md): contact is the first sample above 0.05 N, so one
  // glitch during the approach (an HX711 spike) sets contact early, shifts the fit window and
  // over-reports depth. Only matters at force noise well above the documented 0.01 N.
  it.fails("a single 0.06 N spike during the approach does not move the contact point", () => {
    const s = linearSamples({ k: 0.6, gap: 1.3, maxDepth: 4 });
    const clean = analyzeSamples(s);
    s[3] = { ...s[3], f: CONTACT_THRESHOLD_N + 0.01 };
    expect(Math.abs(analyzeSamples(s).contactDepth - clean.contactDepth)).toBeLessThan(0.15);
  });
});

describe("physics: simulatePress", () => {
  const limitsArb = fc.record({
    k: fc.double({ min: 0.05, max: 6, noNaN: true }),
    maxDepth: fc.double({ min: 0.5, max: 6, noNaN: true }),
    maxForce: fc.double({ min: 0.3, max: 8, noNaN: true }),
    seed: fc.integer({ min: 1, max: 1e6 }),
  });

  it("depth and force limits both end a press, at the first sample past either, never overshooting by more than one step", () => {
    fc.assert(
      fc.property(limitsArb, ({ k, maxDepth, maxForce, seed }) => {
        const raw = simulatePress(flat({ kNormal: k }), AWAY.x, AWAY.theta, 0, { maxDepth, maxForce }, makeRng(seed));
        const s = raw.samples;
        expect(s.length).toBeLessThan(2000);
        const last = s.at(-1)!;
        const pLast = depthFor(k, last.f);
        const prev = s.at(-2)!;
        const pPrev = prev.f > 0 ? depthFor(k, prev.f) : 0;
        // The sample before the last was inside both limits.
        expect(pPrev).toBeLessThan(maxDepth + 1e-3);
        expect(prev.f).toBeLessThan(maxForce + 1e-3);
        if (raw.hitLimit === "depth") {
          expect(pLast).toBeGreaterThanOrEqual(maxDepth - 2e-3);
          expect(pLast).toBeLessThan(maxDepth + 0.0625 + 2e-3);
        } else {
          expect(last.f).toBeGreaterThanOrEqual(maxForce - 1e-3);
          expect(pLast).toBeLessThan(maxDepth + 2e-3);
          expect(last.f).toBeLessThanOrEqual(maxForce + forceAt(k, pLast) - forceAt(k, Math.max(0, pLast - 0.0625)) + 1e-3);
        }
        expect(raw.peakForce).toBeCloseTo(Math.max(...s.map((q) => q.f)), 4);
      }),
      { numRuns: 300 },
    );
  });

  it("the documented 4 mm / 4 N limits: normal wall ends on depth, a hard pocket on force", () => {
    const lim = { maxDepth: 4, maxForce: 4 };
    expect(simulatePress(flat(), AWAY.x, AWAY.theta, 0, lim, makeRng(1)).hitLimit).toBe("depth");
    expect(simulatePress(flat(), 40, 290, 0, lim, makeRng(1)).hitLimit).toBe("force"); // pocket 1, hard
  });

  it("measured stiffness increases strictly with true wall stiffness while the 1–3 mm window has ≥ 4 samples (k ≤ 2.8 N/mm at 4 N)", () => {
    // k ≤ 2.8 N/mm is up to ~4.7× the documented normal wall (0.6 N/mm); hard pockets are 3×.
    fc.assert(
      // Steps of ≥ 5 %: contact is found to the nearest sample, which shifts the window by up to
      // one sample and moves the estimate by ~1–3 % (fast-check found a 2 % step that reads lower).
      fc.property(fc.double({ min: 0.1, max: 2.8, noNaN: true }), fc.double({ min: 1.05, max: 4, noNaN: true }), fc.integer({ min: 1, max: 1e6 }), (k, f, seed) => {
        const lim = { maxDepth: 4, maxForce: 4 };
        const k2 = Math.min(2.8, k * f);
        if (k2 < k * 1.05) return;
        const a = analyzeSamples(simulatePress(flat({ kNormal: k }), AWAY.x, AWAY.theta, 0, lim, makeRng(seed)).samples).stiffness;
        const b = analyzeSamples(simulatePress(flat({ kNormal: k2 }), AWAY.x, AWAY.theta, 0, lim, makeRng(seed)).samples).stiffness;
        expect(b).toBeGreaterThan(a);
      }),
      { numRuns: 300 },
    );
  });

  // FINDING F8 (docs/study/core-findings.md): when a force-limited press leaves fewer than 4
  // samples in the 1–3 mm window, the fit falls back to p ≥ 25 % of max depth, which takes in the
  // shallower, lower-slope part of the curve. The estimate drops by ~5–7 % at the switch, so a
  // stiffer spot can read softer than a less stiff one. Found by fast-check (FC_SEED=1).
  it.fails("measured stiffness stays monotone across the fit-window fallback (k 3.00 → 3.15 N/mm)", () => {
    const lim = { maxDepth: 4, maxForce: 4 };
    const est = (k: number) => analyzeSamples(simulatePress(flat({ kNormal: k }), AWAY.x, AWAY.theta, 0, lim, makeRng(1)).samples).stiffness;
    // With this contact gap, k = 3.00 leaves 4 samples in the 1–3 mm window and k = 3.15 leaves 3.
    expect(est(3.15)).toBeGreaterThan(est(3.0));
  });

  it("reports the secant slope of the F = k d (1 + 0.15 d) model: about 1.6 k on a normal wall", () => {
    // LSQ over 1–3 mm of k(d + 0.15 d²) has slope k(1 + 0.3 · 2) = 1.6 k; contact detection shifts it slightly.
    fc.assert(
      fc.property(fc.double({ min: 0.4, max: 0.8, noNaN: true }), fc.integer({ min: 1, max: 1e6 }), (k, seed) => {
        const raw = simulatePress(flat({ kNormal: k }), AWAY.x, AWAY.theta, 0, { maxDepth: 4, maxForce: 4 }, makeRng(seed));
        expect(analyzeSamples(raw.samples).stiffness / k).toBeGreaterThan(1.55);
        expect(analyzeSamples(raw.samples).stiffness / k).toBeLessThan(1.7);
      }),
    );
  });

  it("drift: −1 % per 100 presses softens the wall by 1 % per 100 presses", () => {
    const ph = flat({ driftPer100: -0.01 });
    const at = (i: number) => analyzeSamples(simulatePress(ph, AWAY.x, AWAY.theta, i, { maxDepth: 4, maxForce: 4 }, makeRng(5)).samples).stiffness;
    expect(at(100) / at(0)).toBeCloseTo(0.99, 3);
    expect(at(500) / at(0)).toBeCloseTo(0.95, 3);
  });

  it("is reproducible from the rng seed alone", () => {
    const a = simulatePress(DEFAULT_PHANTOM, 60, 215, 7, { maxDepth: 4, maxForce: 4 }, makeRng(99));
    const b = simulatePress(DEFAULT_PHANTOM, 60, 215, 7, { maxDepth: 4, maxForce: 4 }, makeRng(99));
    expect(b).toEqual(a);
  });
});
