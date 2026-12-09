// B1 (task 02b): findings clustering (findClusters).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, POCKETS, angleDiff, findClusters, wrapDeg } from "../src/index";
import type { Finding, PassKind, Press, StiffClass } from "../src/types";
import { mkPress } from "./helpers";

const G = DEFAULT_GRID;
let nextId = 1;
const P = (x: number, theta: number, pass: PassKind, cls: StiffClass = "stiffer", rel?: number) =>
  mkPress(nextId++, x, wrapDeg(theta), pass, { cls, rel });
/** A block of fine presses of one class: xs × thetas. */
const block = (xs: number[], ths: number[], cls: StiffClass = "stiffer", pass: PassKind = "fine") => xs.flatMap((x) => ths.map((th) => P(x, th, pass, cls)));

/**
 * Dense raster scenes for the rotation and order properties. Sparse random cells almost never
 * touch, so a property over them only ever sees one-cell findings. Here: 1–3 blobs, each a window
 * of 2–5 × 2–8 fine cells filled at about 70 %, of one class and with its own rel values, plus up
 * to 12 scattered cells of any class. Blob windows may start anywhere in θ, so some already wrap.
 */
type Blob = { xi: number; ti: number; w: number; h: number; cls: StiffClass; fill: boolean[]; rel: number[] };
type Scene = { blobs: Blob[]; noise: { xi: number; ti: number; cls: StiffClass; rel: number }[] };
const unit = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);
const blobArb: fc.Arbitrary<Blob> = fc.record({
  w: fc.integer({ min: 2, max: 5 }),
  h: fc.integer({ min: 2, max: 8 }),
  xi: fc.integer({ min: 0, max: 25 }),
  ti: fc.integer({ min: 0, max: 71 }),
  cls: fc.constantFrom<StiffClass>("stiffer", "softer"),
  fill: fc.array(fc.integer({ min: 0, max: 9 }).map((n) => n < 7), { minLength: 40, maxLength: 40 }),
  rel: fc.array(unit, { minLength: 40, maxLength: 40 }),
});
const sceneArb: fc.Arbitrary<Scene> = fc.record({
  blobs: fc.array(blobArb, { minLength: 1, maxLength: 3 }),
  noise: fc.array(
    fc.record({ xi: fc.integer({ min: 0, max: 30 }), ti: fc.integer({ min: 0, max: 71 }), cls: fc.constantFrom<StiffClass>("stiffer", "softer", "normal"), rel: unit }),
    { maxLength: 12 },
  ),
});
/** Cells of a blob as (xi, ti, k): ti wraps; k indexes fill/rel. The window's corner is always kept. */
const blobCells = (b: Blob) =>
  Array.from({ length: b.w * b.h }, (_, k) => ({ xi: b.xi + (k % b.w), ti: (b.ti + Math.floor(k / b.w)) % 72, k })).filter((c) => c.k === 0 || b.fill[c.k]);
/** Presses of a scene rotated by `shift` fine cells; later cells win a shared lattice point. */
function scenePresses(scene: Scene, shift: number): Press[] {
  /** A rel consistent with the class at the default thresholds, from u in [0, 1]. */
  const relOf = (cls: StiffClass, u: number) => (cls === "normal" ? 0.75 + 0.7 * u : cls === "stiffer" ? 1.5 + 1.5 * u : 0.2 + 0.5 * u);
  const at = new Map<string, { xi: number; ti: number; cls: StiffClass; rel: number }>();
  for (const n of scene.noise) at.set(`${n.xi}|${n.ti}`, { ...n, rel: relOf(n.cls, n.rel) });
  for (const b of scene.blobs) for (const c of blobCells(b)) at.set(`${c.xi}|${c.ti}`, { xi: c.xi, ti: c.ti, cls: b.cls, rel: relOf(b.cls, b.rel[c.k]) });
  return [...at.values()].map((c, i) => mkPress(i + 1, c.xi * 5, wrapDeg((c.ti + shift) * 5), "raster", { cls: c.cls, rel: c.rel }));
}
/** A shift that puts the 0/360 seam strictly inside one blob's θ window (between rows k-1 and k). */
const seamShiftArb = (scene: Scene) =>
  fc.tuple(fc.nat({ max: scene.blobs.length - 1 }), fc.nat()).map(([bi, r]) => {
    const b = scene.blobs[bi];
    const k = 1 + (r % (b.h - 1));
    return (72 - ((b.ti + k) % 72)) % 72;
  });
/**
 * `got` is `want` rotated by `dTheta` degrees: same count; each finding pairs with one of the same
 * class, cell count, extents and mean rel, at the same x and the rotated θ (to 0.1 rounding).
 */
function expectSameFindings(got: Finding[], want: Finding[], dTheta: number) {
  expect(got.length).toBe(want.length);
  const free = [...got];
  for (const w of want) {
    const t = wrapDeg(w.theta + dTheta);
    const i = free.findIndex(
      (g) =>
        g.cls === w.cls &&
        g.cells === w.cells &&
        Math.abs(g.extentX - w.extentX) <= 0.11 &&
        Math.abs(g.extentTheta - w.extentTheta) <= 0.11 &&
        Math.abs(g.meanRel - w.meanRel) <= 0.011 &&
        Math.abs(g.x - w.x) <= 0.11 &&
        Math.abs(angleDiff(g.theta, t)) <= 0.11,
    );
    expect(i, `no match for ${JSON.stringify(w)} rotated ${dTheta}° in ${JSON.stringify(got)}`).toBeGreaterThanOrEqual(0);
    free.splice(i, 1);
  }
}

describe("findClusters: single cells", () => {
  it("one stiffer fine cell is one finding the size of a fine cell", () => {
    const f = findClusters([P(70, 180, "fine")], G);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ cls: "stiffer", x: 70, theta: 180, extentX: 5, extentTheta: 5, cells: 1 });
  });

  it("one softer raster cell is one finding the size of a fine cell", () => {
    expect(findClusters([P(70, 180, "raster", "softer", 0.5)], G)[0]).toMatchObject({ cls: "softer", extentX: 5, extentTheta: 5, cells: 1, meanRel: 0.5 });
  });

  it("an unrefined coarse cell is one finding the size of a coarse cell", () => {
    expect(findClusters([P(70, 180, "coarse")], G)[0]).toMatchObject({ extentX: 10, extentTheta: 15, cells: 1 });
  });

  it("normal and calibration presses never make findings", () => {
    expect(findClusters([P(70, 180, "fine", "normal"), P(30, 90, "calib")], G)).toEqual([]);
  });
});

describe("findClusters: separation and joining", () => {
  it("side-by-side and diagonal fine cells join (8-connectivity); a one-cell gap separates", () => {
    expect(findClusters([P(70, 180, "fine"), P(75, 185, "fine")], G)).toHaveLength(1);
    expect(findClusters([P(70, 180, "fine"), P(80, 180, "fine")], G)).toHaveLength(2);
    expect(findClusters([P(70, 180, "fine"), P(70, 190, "fine")], G)).toHaveLength(2);
  });

  it("stiffer and softer cells next to each other are separate findings", () => {
    const f = findClusters([...block([70, 75], [180, 185]), ...block([80, 85], [180, 185], "softer")], G);
    expect(f.map((x) => x.cls).sort()).toEqual(["softer", "stiffer"]);
  });

  it("regression 11/23: refined coarse cells do not bridge two nearby fine clusters", () => {
    // Two 3×3 fine blobs with one normal fine column between them (x 70–80 and x 90–100),
    // and the flagged coarse cells under each blob, whose 10 mm footprints would touch.
    const presses = [
      P(80, 180, "coarse"),
      P(90, 180, "coarse"),
      ...block([70, 75, 80], [175, 180, 185]).filter((p) => !(p.x === 80 && p.theta === 180)),
      ...block([85], [175, 180, 185], "normal"),
      ...block([90, 95, 100], [175, 180, 185]).filter((p) => !(p.x === 90 && p.theta === 180)),
    ];
    const f = findClusters(presses, G);
    expect(f).toHaveLength(2);
    // Centres land within 1 mm of the blob centres (75, 95), not exactly on them: the coarse
    // press at each blob's inner corner is dropped and not re-pressed (finding F2).
    expect(Math.abs(f[0].x - 75)).toBeLessThan(1);
    expect(Math.abs(f[1].x - 95)).toBeLessThan(1);
  });

  it("property: k well-separated fine blobs give exactly k findings, each at its blob centre", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.record({ col: fc.integer({ min: 0, max: 4 }), row: fc.integer({ min: 0, max: 11 }) }), {
          selector: (b) => `${b.col}|${b.row}`,
          maxLength: 10,
        }),
        fc.constantFrom<StiffClass>("stiffer", "softer"),
        (blobs, cls) => {
          // Blobs on a 30 mm × 30° lattice, each a 3×3 block of fine cells: gaps of ≥ 3 fine cells.
          const presses = blobs.flatMap((b) => block([0, 5, 10].map((d) => 10 + 30 * b.col + d), [0, 5, 10].map((d) => 30 * b.row + d), cls));
          const f = findClusters(presses, G);
          expect(f).toHaveLength(blobs.length);
          for (const b of blobs) expect(f.some((x) => x.x === 15 + 30 * b.col && x.theta === wrapDeg(30 * b.row + 5) && x.cells === 9)).toBe(true);
        },
      ),
    );
  });
});

describe("findClusters: wrap-around at θ = 0/360", () => {
  it("cells either side of 0° are one finding centred on the seam", () => {
    const f = findClusters(block([50], [350, 355, 0, 5]), G);
    expect(f).toHaveLength(1);
    expect(f[0].theta).toBeCloseTo(357.5, 1);
    expect(f[0].extentTheta).toBe(20);
    expect(f[0].cells).toBe(4);
  });

  it("a coarse cell at 0° and one at 345° touch across the seam", () => {
    expect(findClusters([P(50, 0, "coarse"), P(50, 345, "coarse")], G)).toHaveLength(1);
  });

  // FINDING F9 (docs/study/core-findings.md): the centre is wrapped and then rounded to 0.1°, so a
  // centre in (359.95°, 360°) is reported as 360.0, outside [0, 360). Found by the rotation
  // property below. Weights |ln rel|: 355° (rel 2.5) slightly outweighs 5° (rel 2.44), centre ≈ 359.96°.
  it.fails("a finding centred just below 360° is reported in [0, 360)", () => {
    const f = findClusters([P(50, 355, "fine", "stiffer", 2.5), P(50, 0, "fine", "stiffer", 2.5), P(50, 5, "fine", "stiffer", 2.44)], G);
    expect(f).toHaveLength(1);
    expect(f[0].theta).toBeLessThan(360);
  });

  it("property: rotating every press by the same angle rotates the findings and changes nothing else", () => {
    // `shift` is either any whole number of fine cells or one chosen so that a blob straddles the
    // 0/360 seam after rotating (see seamShiftArb), so most cases join cells across the seam.
    fc.assert(
      fc.property(
        sceneArb.chain((scene) => fc.tuple(fc.constant(scene), fc.oneof(fc.integer({ min: 0, max: 71 }), seamShiftArb(scene)))),
        ([scene, shift]) => {
          const a = findClusters(scenePresses(scene, 0), G);
          const b = findClusters(scenePresses(scene, shift), G);
          for (const f of [...a, ...b]) {
            // The reported centre must already be wrapped: no re-wrapping here. 360 itself is
            // allowed only because of finding F9 (its own it.fails test below); anything else
            // outside [0, 360) fails.
            expect(f.theta).toBeGreaterThanOrEqual(0);
            expect(f.theta).toBeLessThanOrEqual(360);
          }
          expectSameFindings(b, a, shift * 5);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("property: the order presses arrive in does not change the findings", () => {
    fc.assert(
      fc.property(sceneArb, fc.integer({ min: 0, max: 71 }), fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 400, maxLength: 400 }), (scene, shift, keys) => {
        const ps = scenePresses(scene, shift);
        const a = findClusters(ps, G);
        expectSameFindings(findClusters(ps.toReversed(), G), a, 0);
        // An arbitrary permutation as well as the reverse.
        const shuffled = ps.map((p, i) => [keys[i % keys.length] + i * 1e-6, p] as const).sort((p, q) => p[0] - q[0]).map(([, p]) => p);
        expectSameFindings(findClusters(shuffled, G), a, 0);
      }),
      { numRuns: 300 },
    );
  });

  it("the scene generator gives multi-cell findings and findings across the seam", () => {
    // Guards the two properties above against going vacuous again (B1 review, 11/24: the old
    // sparse generator gave a multi-cell finding in 1 % of draws and a seam-crossing one in none). Measured: 299 and 135 of 300.
    const draws = fc.sample(
      sceneArb.chain((scene) => fc.tuple(fc.constant(scene), fc.oneof(fc.integer({ min: 0, max: 71 }), seamShiftArb(scene)))),
      { numRuns: 300, seed: 1 },
    );
    let multi = 0;
    let seam = 0;
    for (const [scene, shift] of draws) {
      const f = findClusters(scenePresses(scene, shift), G);
      if (f.some((x) => x.cells > 1)) multi++;
      // Cells on both sides of 0°: the finding's θ span contains the seam with room for a cell each side.
      if (f.some((x) => x.cells > 1 && Math.abs(angleDiff(x.theta, 0)) < x.extentTheta / 2 - 2.4)) seam++;
    }
    expect(multi).toBeGreaterThan(270);
    expect(seam).toBeGreaterThan(100);
  });
});

describe("findClusters: refined coarse cells", () => {
  // Review round 2: the first version of this test used a symmetric 3 × 3 fine block around the
  // coarse press, whose extent contains the coarse footprint, so it gave the same answer whether
  // the refined coarse press was dropped, kept or used as evidence. Both scenes below are
  // one-sided, so the answer depends on which cells are used.
  it("a refined coarse cell is dropped: the finding is its fine presses only (centre, extent and cell count)", () => {
    // Stiffer coarse press at (70, 180); stiffer fine presses on its +x side only. They lie within
    // half a coarse cell of it (5 mm), so the coarse press counts as refined.
    const presses = [P(70, 180, "coarse"), ...block([75], [175, 180, 185])];
    const f = findClusters(presses, G);
    expect(f).toHaveLength(1);
    // Kept as a cell, the coarse press would make this 4 cells; used as evidence, x 72.5 and extentX 10.
    expect(f[0]).toMatchObject({ x: 75, theta: 180, extentX: 5, extentTheta: 15, cells: 3 });
  });

  it("a cluster of an unrefined coarse cell and adjacent fine cells: centre and extent from the fine cells, cells counts all", () => {
    // Fine presses at θ 190 and 195 touch the coarse cell's footprint (172.5–187.5°) but lie more
    // than half a coarse cell (7.5°) from its press, so the coarse press is not refined and stays
    // in the cluster. "Prefer the finest evidence available": the finding is placed by the fine cells.
    const presses = [P(70, 180, "coarse"), P(70, 190, "fine"), P(70, 195, "fine")];
    const f = findClusters(presses, G);
    expect(f).toHaveLength(1);
    // With the coarse cell used as evidence: θ ≈ 188.3, extentX 10, extentTheta 25.
    expect(f[0]).toMatchObject({ x: 70, theta: 192.5, extentX: 5, extentTheta: 10, cells: 3 });
  });

  it("a coarse-only cluster (nothing refined) is placed by its coarse cells", () => {
    const f = findClusters([P(70, 180, "coarse"), P(80, 180, "coarse")], G);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ x: 75, theta: 180, extentX: 20, extentTheta: 15, cells: 2 });
  });

  it("meanRel is the mean of the cells' rel, and the centre is weighted by |ln rel|", () => {
    // Three fine cells in a row with rel 2, 3 and 4. Mean rel 3 (the largest is 4).
    // Weights ln 2, ln 3, ln 4 (+0.001 each) = 0.694, 1.100, 1.387:
    // x = (50 × 0.694 + 55 × 1.100 + 60 × 1.387) ÷ 3.181 = 56.09. Unweighted it would be 55.
    const f = findClusters([P(50, 100, "fine", "stiffer", 2), P(55, 100, "fine", "stiffer", 3), P(60, 100, "fine", "stiffer", 4)], G);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ x: 56.1, theta: 100, meanRel: 3, cells: 3, extentX: 15, extentTheta: 5 });
  });

  it("nearestPocket is the pocket nearest the finding, for each of the five pockets", () => {
    // Review round 2: the first version only placed a finding at pocket 1, which is also the
    // function's starting value, so a nearestPocket that looked at pocket 1 alone passed.
    for (const pk of POCKETS) {
      const [f] = findClusters([P(pk.x, pk.theta, "fine")], G);
      expect(f.nearestPocket, `finding at pocket ${pk.id}`).toBe(pk.id);
    }
    expect(POCKETS.map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it("locErr is the distance to the nearest pocket, and is only given with ground truth", () => {
    const gt = { 1: "hard", 2: "soft", 3: "normal", 4: "hard", 5: "normal" } as const;
    const p1 = POCKETS[0];
    const [a] = findClusters([P(p1.x, p1.theta, "fine")], G);
    expect(a.locErr_mm).toBeUndefined();
    const [b] = findClusters([P(p1.x + 3, p1.theta, "fine")], G, gt);
    expect(b).toMatchObject({ nearestPocket: 1, locErr_mm: 3 });
    // A pocket other than the first: 3 mm from pocket 4 is 60 mm from pocket 1.
    const p4 = POCKETS[3];
    const [c] = findClusters([P(p4.x - 3, p4.theta, "fine")], G, gt);
    expect(c).toMatchObject({ nearestPocket: 4, locErr_mm: 3 });
    // 5° around the tube from pocket 2 is 3.36 mm of arc (r 38.45 mm), reported to 0.1 mm.
    const p2 = POCKETS[1];
    const [d] = findClusters([P(p2.x, p2.theta + 5, "fine")], G, gt);
    expect(d).toMatchObject({ nearestPocket: 2, locErr_mm: 3.4 });
  });

  // FINDING F2 (docs/study/core-findings.md): the planner does not re-press the coarse point when
  // refining (it is already a fine lattice point), but findClusters then drops that coarse press
  // because it was refined. The strongest reading, at the centre of the flagged cell, is lost: a
  // lump only that press saw disappears from the adaptive map, though raster would report it.
  it.fails("after refinement, a coarse press at a fine lattice point still counts as evidence there", () => {
    const presses = [P(70, 180, "coarse", "stiffer", 2), ...block([60, 65, 70, 75, 80], [170, 175, 180, 185, 190], "normal").filter((p) => !(p.x === 70 && p.theta === 180))];
    const f = findClusters(presses, G);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ x: 70, theta: 180, extentX: 5, extentTheta: 5 });
  });
});
