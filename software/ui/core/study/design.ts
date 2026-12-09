// Task 02b B2: the study design. Every condition, every seed, in a fixed order.
// SIMULATION ONLY: every number this design produces comes from the simulated phantom.
import { DEFAULT_CONTENTS } from "../src/phantom";
import { DEMO_REGION, FULL_REGION } from "../src/planner";
import { VALIDATION_REGION } from "../src/fixtures";
import type { GridStep, GroundTruth, PocketContents, Region } from "../src/types";

export const REGIONS = { full: FULL_REGION, section: VALIDATION_REGION, demo: DEMO_REGION } as const satisfies Record<string, Region>;
export type RegionName = keyof typeof REGIONS;
const ALL_REGIONS: RegionName[] = ["full", "section", "demo"];

/**
 * Coarse grids. Fine stays 5 mm × 5° (the documented fine grid). Each coarse step is a whole
 * multiple of the fine step, and every region span is covered to its edge (core finding F3):
 * "coarser" is 2× in both axes (≈ 20 × 20 mm cells); "finer" is the nearest whole-fine-cell step
 * below the default (5 mm × 10°, ≈ 5 × 6.7 mm). For the full tube the coarser grid's last column
 * is x 140, whose cell reaches exactly x 150, so no strip is left uncovered.
 */
export const COARSE: Record<CoarseName, GridStep> = {
  default: { dx: 10, dth: 15 },
  coarser: { dx: 20, dth: 30 },
  finer: { dx: 5, dth: 10 },
};
export type CoarseName = "default" | "coarser" | "finer";
export const FINE: GridStep = { dx: 5, dth: 5 };

/** Documented estimates (docs/decisions.md, docs/data-model.md); the noise factors scale these. */
export const DOC = { spread: 0.04, noise: 0.02, driftPer100: -0.01, forceNoise: 0.01 };

export type Condition = {
  region: RegionName;
  /** Pocket 1–5 contents as letters: H hard, S soft, N normal plug, E empty. */
  contents: string;
  spreadMult: number;
  noiseMult: number;
  drift: boolean;
  stiffer: number;
  softer: number;
  margin: number;
  coarse: CoarseName;
  hardRel: number;
  softRel: number;
  diameter: number;
  /** Rigid shift of all five pocket centres against the scan lattice, mm and degrees (0 = as planned). */
  shiftX: number;
  shiftTheta: number;
};

export type Task = { experiment: string; condition: string; seed: number; c: Condition };

const LETTER: Record<PocketContents, string> = { hard: "H", soft: "S", normal: "N", empty: "E" };
const KIND: Record<string, PocketContents> = { H: "hard", S: "soft", N: "normal", E: "empty" };
export const contentsCode = (gt: GroundTruth) => ([1, 2, 3, 4, 5] as const).map((i) => LETTER[gt[i]]).join("");
export const contentsOf = (code: string): GroundTruth => ({
  1: KIND[code[0]],
  2: KIND[code[1]],
  3: KIND[code[2]],
  4: KIND[code[3]],
  5: KIND[code[4]],
});

export const BASE: Omit<Condition, "region"> = {
  contents: contentsCode(DEFAULT_CONTENTS), // HSNHN
  spreadMult: 1,
  noiseMult: 1,
  drift: true,
  stiffer: 1.5,
  softer: 0.7,
  margin: 1,
  coarse: "default",
  hardRel: 3.0,
  softRel: 0.5,
  diameter: 20,
  shiftX: 0,
  shiftTheta: 0,
};

/** The default phantom's own seed: the decisions.md numbers were taken with it. */
export const DEFAULT_SEED = 571;

export type DesignOptions = { seeds: number; baselineSeeds: number; quick: boolean };
export const FULL_DESIGN: DesignOptions = { seeds: 30, baselineSeeds: 200, quick: false };
/** A small design with the same structure, for tests and a smoke run (`--quick`). Not for the report. */
export const QUICK_DESIGN: DesignOptions = { seeds: 2, baselineSeeds: 3, quick: true };

/** Seeds 1..n: common random numbers, so conditions are compared on the same walls (the press noise is one seeded stream in press order, so it matches position by position only between runs with the same plan). */
const seedList = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

const fmt = (v: number) => String(v);
const label = (parts: [string, string | number | boolean][]) => parts.map(([k, v]) => `${k}=${v}`).join(",");

const ALL_CODES: string[] = (() => {
  const out: string[] = [];
  const L = ["H", "S", "N", "E"];
  for (let i = 0; i < 4 ** 5; i++) {
    let s = "";
    let v = i;
    for (let k = 0; k < 5; k++) {
      s += L[v % 4];
      v = Math.floor(v / 4);
    }
    out.push(s);
  }
  return out.toSorted();
})();

/** Fine-lattice offsets covering one coarser cell (20 mm × 30°): x −5 … 10 mm × θ 0 … 25°. */
const ALIGN_ON: [number, number][] = [-5, 0, 5, 10].flatMap((sx) => [0, 5, 10, 15, 20, 25].map((sth) => [sx, sth] as [number, number]));
/** Half a fine cell off the lattice, at each of the 6 positions of the default coarse cell. */
const ALIGN_OFF: [number, number][] = [2.5, 7.5].flatMap((sx) => [2.5, 7.5, 12.5].map((sth) => [sx, sth] as [number, number]));
export const ALIGN_OFFSETS: [number, number][] = [...ALIGN_ON, ...ALIGN_OFF];
/** The 12 offsets that are distinct modulo the default coarse cell (10 mm × 15°). */
export const ALIGN_OFFSETS_DEFAULT_CELL: [number, number][] = [...ALIGN_ON.filter(([sx, sth]) => sx >= 0 && sx < 10 && sth < 15), ...ALIGN_OFF];

/**
 * The experiments. One-factor-at-a-time sweeps around the documented baseline, crossed where an
 * interaction is the question (noise × thresholds, strength × noise, size × coarse grid).
 */
export function buildDesign(o: DesignOptions = FULL_DESIGN): Task[] {
  const tasks: Task[] = [];
  const seeds = seedList(o.seeds);
  const regions = o.quick ? (["section", "demo"] as RegionName[]) : ALL_REGIONS;
  const add = (experiment: string, condition: string, c: Condition, ss: number[]) => {
    for (const seed of ss) tasks.push({ experiment, condition, seed, c });
  };

  // reproduce: the default phantom with its own seed, as in docs/decisions.md.
  for (const region of ALL_REGIONS) add("reproduce", "default phantom, seed 571", { ...BASE, region }, [DEFAULT_SEED]);

  // baseline: documented settings and contents over many walls.
  for (const region of regions) add("baseline", "documented settings", { ...BASE, region }, seedList(o.baselineSeeds));

  // contents_all: every combination of the five pockets (4^5 = 1024), one wall each.
  // Demo sector: its three pockets (1–3) in all 64 combinations, pockets 4–5 normal, o.seeds each.
  const codes = o.quick ? ALL_CODES.filter((_, i) => i % 64 === 0) : ALL_CODES;
  codes.forEach((code, i) => {
    for (const region of regions.filter((r) => r !== "demo")) add("contents_all", `contents=${code}`, { ...BASE, region, contents: code }, [10000 + i]);
  });
  const demoCodes = [...new Set(codes.map((c) => c.slice(0, 3) + "NN"))].toSorted();
  for (const code of demoCodes) add("contents_all", `contents=${code}`, { ...BASE, region: "demo", contents: code }, seeds);

  // contents_named: named phantoms, o.seeds walls each.
  const named: [string, string][] = [
    ["default", "HSNHN"],
    ["no lumps", "NNNNN"],
    ["all hard", "HHHHH"],
    ["all soft", "SSSSS"],
    ["all empty", "EEEEE"],
    ["one hard (pocket 1)", "HNNNN"],
    ["one soft (pocket 2)", "NSNNN"],
  ];
  for (const region of regions) for (const [name, code] of named) add("contents_named", `${name} (${code})`, { ...BASE, region, contents: code }, seeds);

  // noise: wall spread × press noise × drift, full factorial.
  const mults = [0.5, 1, 2, 3];
  for (const region of regions)
    for (const s of mults)
      for (const n of mults)
        for (const drift of [true, false])
          add("noise", label([["spread", `${fmt(s)}x`], ["noise", `${fmt(n)}x`], ["drift", drift ? "on" : "off"]]), { ...BASE, region, spreadMult: s, noiseMult: n, drift }, seeds);

  // thresholds: stiffer × softer, crossed with overall noise (spread and press noise scaled together).
  for (const region of regions)
    for (const m of mults)
      for (const st of [1.3, 1.5, 1.8])
        for (const so of [0.6, 0.7, 0.8])
          add("thresholds", label([["stiffer", st], ["softer", so], ["noise", `${fmt(m)}x`]]), { ...BASE, region, spreadMult: m, noiseMult: m, stiffer: st, softer: so }, seeds);

  // planner: refine margin × coarse grid, crossed with noise 1× and 2×.
  for (const region of regions)
    for (const m of [1, 2])
      for (const coarse of ["default", "coarser", "finer"] as CoarseName[])
        for (const margin of [0, 1, 2])
          add("planner", label([["margin", margin], ["coarse", coarse], ["noise", `${m}x`]]), { ...BASE, region, margin, coarse, spreadMult: m, noiseMult: m }, seeds);

  // strength: how subtle can a lump be. Contents HSNHN: pockets 1 and 4 hard, pocket 2 soft.
  for (const region of regions)
    for (const m of [1, 2])
      for (const hardRel of [3.0, 2.0, 1.5])
        for (const softRel of [0.5, 0.7])
          add("strength", label([["hard", `${fmt(hardRel)}x`], ["soft", `${fmt(softRel)}x`], ["noise", `${m}x`]]), { ...BASE, region, hardRel, softRel, spreadMult: m, noiseMult: m }, seeds);

  // size: pocket diameter × coarse grid, crossed with noise 1× and 2×.
  for (const region of regions)
    for (const m of [1, 2])
      for (const coarse of ["default", "coarser"] as CoarseName[])
        for (const diameter of [20, 15, 10])
          add("size", label([["diameter", `${diameter}mm`], ["coarse", coarse], ["noise", `${m}x`]]), { ...BASE, region, diameter, coarse, spreadMult: m, noiseMult: m }, seeds);

  // demo: options for the demo sector (decisions.md open question 1).
  const demoContents: [string, string][] = [
    ["hard + soft + normal (default)", "HSNHN"],
    ["drop the soft pocket", "HNNHN"],
    ["two hard", "HHNHN"],
  ];
  for (const [name, code] of demoContents)
    for (const margin of [0, 1, 2]) add("demo", label([["sector", name], ["margin", margin]]), { ...BASE, region: "demo", contents: code, margin }, seeds);

  // alignment (review round 2): where the pockets sit against the scan lattice. Every experiment
  // above leaves the five pocket centres at their planned positions, which are all on the fine
  // lattice and, for the three planned lumps, within 3.4 mm of a default coarse press. Here all
  // five centres are shifted rigidly (study/overrides.ts), which is what a homing or
  // phantom-seating offset does on hardware.
  //   - on-lattice offsets: every fine-lattice position inside one coarser cell (20 mm × 30°):
  //     4 × 6 = 24. Modulo the default coarse cell (10 mm × 15°) these are its 6 positions, 4 times.
  //   - off-lattice offsets: half a fine cell in both axes (2.5 mm, 2.5°) added to the 6 positions
  //     of the default cell, so lump centres fall between fine presses.
  // x shifts run −5 … +10 mm so that all five pockets stay inside the 100 mm section. Full tube and
  // section only: in the demo sector pockets 1 and 2 sit next to the sector's θ edges, so a shift
  // moves a lump out of the scanned region, which is a different question.
  // Ø20 is run on the default and the coarser grid; Ø10 on the default grid at the 12 offsets that
  // are distinct modulo its cell. Documented noise, thresholds and margin.
  for (const region of regions.filter((r) => r !== "demo")) {
    for (const [sx, sth] of ALIGN_OFFSETS)
      for (const coarse of ["default", "coarser"] as CoarseName[])
        add("alignment", label([["shift_x", `${sx}mm`], ["shift_theta", `${sth}deg`], ["diameter", "20mm"], ["coarse", coarse]]), { ...BASE, region, coarse, shiftX: sx, shiftTheta: sth }, seeds);
    for (const [sx, sth] of ALIGN_OFFSETS_DEFAULT_CELL)
      add("alignment", label([["shift_x", `${sx}mm`], ["shift_theta", `${sth}deg`], ["diameter", "10mm"], ["coarse", "default"]]), { ...BASE, region, diameter: 10, shiftX: sx, shiftTheta: sth }, seeds);
  }

  return tasks;
}
