// Deterministic simulated trials so the Trials and Results screens have data without hardware.
import { DEFAULT_PHANTOM, phantomWith } from "./phantom";
import { DEFAULT_THRESHOLDS, withRelative } from "./metrics";
import { DEFAULT_GRID } from "./planner";
import { DEFAULT_LIMITS, buildPress, pressDurationOf, simulateRun } from "./simrun";
import { simulatePress } from "./physics";
import { makeRng } from "./rng";
import type { GroundTruth, PocketContents, Region, Run } from "./types";

/** The validated section: 100 mm, full turn (covers all five pockets). */
export const VALIDATION_REGION: Region = { x0: 20, x1: 120, th0: 0, th1: 360 };

const KINDS: PocketContents[] = ["hard", "soft", "normal", "empty"];

function trialContents(seed: number): GroundTruth {
  const r = makeRng(seed * 7919);
  const pick = () => KINDS[Math.floor(r.next() * 4)];
  return { 1: pick(), 2: pick(), 3: pick(), 4: pick(), 5: pick() };
}

const day = (i: number) => new Date(Date.UTC(2026, 10, 20 + Math.floor(i / 4), 14 + (i % 4), 10 * i, 0)).toISOString();

/** 10 adaptive + 3 raster trials (one stopped early) and a calibration series. */
export function generateTrials(): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < 13; i++) {
    const seed = 1000 + i;
    const contents = i === 0 ? DEFAULT_PHANTOM.contents : trialContents(seed);
    const phantom = phantomWith(contents, { ...DEFAULT_PHANTOM, seed });
    const mode = i % 4 === 3 ? "raster" : "adaptive";
    const run = simulateRun(
      { mode, region: VALIDATION_REGION, grid: DEFAULT_GRID, limits: DEFAULT_LIMITS, thresholds: DEFAULT_THRESHOLDS, groundTruth: contents },
      { phantom, seed, name: `Trial ${String(i + 1).padStart(2, "0")}`, startedAt: day(i), maxPresses: i === 9 ? 180 : undefined },
    );
    runs.push(run);
  }
  runs.push(generateCalibration());
  return runs;
}

/** Press one spot N times (normal wall). */
export function generateCalibration(n = 30, at = { x: 30, theta: 90 }, seed = 4242): Run {
  const rng = makeRng(seed);
  const phantom = { ...DEFAULT_PHANTOM, seed };
  let t = 0;
  let presses = Array.from({ length: n }, (_, i) => {
    const raw = simulatePress(phantom, at.x, at.theta, i, DEFAULT_LIMITS, rng);
    const p = buildPress(raw, i + 1, t * 1000, at.x, at.theta, "calib");
    t += pressDurationOf(raw) + 0.3;
    return p;
  });
  presses = withRelative(presses);
  return {
    id: `calib-${seed}`,
    name: `Repeatability, ${n} presses at x ${at.x} mm, θ ${at.theta}°`,
    startedAt: day(14),
    mode: "calib",
    region: { x0: at.x, x1: at.x, th0: at.theta, th1: at.theta },
    grid: DEFAULT_GRID,
    limits: DEFAULT_LIMITS,
    presses,
    findings: [],
    duration_s: Math.round(t),
    source: "simulator",
    seed,
    outcome: "complete",
    planned: n,
    stepLoss: { adv_mm: 0.012, rot_deg: 0.05 },
  };
}
