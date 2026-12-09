// Task 02b B3: core findings surfaced by the simulated study (docs/study/core-findings.md, F11).
// Minimal failing tests marked `it.fails`; core is not changed by this run.
import { describe, expect, it } from "vitest";
import { findClusters, wrapDeg } from "../src/index";
import type { Grid, PassKind, StiffClass } from "../src/types";
import { mkPress } from "./helpers";

let nextId = 1;
const P = (x: number, theta: number, pass: PassKind, cls: StiffClass = "stiffer") => mkPress(nextId++, x, wrapDeg(theta), pass, { cls, rel: cls === "stiffer" ? 2.5 : 1 });

describe("findClusters with a coarse step equal to the fine step in x (study 'finer' grid, 5 mm × 10°)", () => {
  // FINDING F11 (docs/study/core-findings.md): with coarse 5 mm × 10° over fine 5 mm × 5°, the
  // adaptive planner refines only the odd 5° columns (the even ones are coarse points already).
  // findClusters then drops every refined coarse press (|Δθ| ≤ 5° to a fine press), so what is left
  // are fine columns 10° apart, which are not adjacent at the 5° fine step. One lump becomes a strip
  // of one-column findings: one hit plus several false alarms per pocket in the study.
  it.fails("one stiffer 3 × 3-coarse-cell lump on the 5 mm × 10° coarse grid gives one finding", () => {
    const grid: Grid = { coarse: { dx: 5, dth: 10 }, fine: { dx: 5, dth: 5 } };
    const xs = [35, 40, 45];
    const coarse = xs.flatMap((x) => [280, 290, 300].map((th) => P(x, th, "coarse")));
    // Refinement adds the odd 5° columns inside and one fine cell around (margin 1), all stiffer
    // inside the lump.
    const fine = xs.flatMap((x) => [275, 285, 295, 305].map((th) => P(x, th, "fine")));
    const f = findClusters([...coarse, ...fine], grid);
    expect(f.filter((x) => x.cls === "stiffer")).toHaveLength(1);
  });
});
