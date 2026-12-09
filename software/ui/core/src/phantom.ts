// Simulated phantom: foam-lined tube with five numbered pockets. Values are (est.) from docs/data-model.md.
import { hashNormal } from "./rng";
import { surfaceDistance } from "./geometry";
import type { GroundTruth, PhantomConfig, PocketContents, PocketDef, PocketId } from "./types";

export const POCKETS: PocketDef[] = [
  { id: 1, x: 40, theta: 290, diameter: 20 },
  { id: 2, x: 60, theta: 215, diameter: 20 },
  { id: 3, x: 80, theta: 255, diameter: 20 },
  { id: 4, x: 100, theta: 300, diameter: 20 },
  { id: 5, x: 110, theta: 190, diameter: 20 },
];

export const DEFAULT_CONTENTS: GroundTruth = { 1: "hard", 2: "soft", 3: "normal", 4: "hard", 5: "normal" };

export const DEFAULT_PHANTOM: PhantomConfig = {
  seed: 571,
  contents: DEFAULT_CONTENTS,
  kNormal: 0.6,
  spread: 0.04, // ~±8% at 2 sigma
  noise: 0.02, // ~±4% at 2 sigma
  forceNoise: 0.01,
  driftPer100: -0.01,
};

/** Relative stiffness at the pocket centre for each kind of contents (est.). */
export const CONTENT_REL: Record<PocketContents, number> = { hard: 3.0, soft: 0.5, normal: 1.0, empty: 0.4 };

/** Falloff from the pocket edge over about the tip radius (5 mm). */
const FALLOFF_MM = 5;

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Weight of a pocket's effect at a given surface distance from its centre. */
export function pocketWeight(distMm: number, diameter = 20): number {
  const r = diameter / 2;
  return 1 - smoothstep(r, r + FALLOFF_MM, distMm);
}

/** Smooth cell-to-cell spread: bilinear interpolation of a hashed lattice (5 mm × 5°). */
function spreadField(seed: number, x: number, theta: number): number {
  const gx = x / 5;
  const gy = (((theta % 360) + 360) % 360) / 5;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const n = (i: number, j: number) => hashNormal(seed, i, ((j % 72) + 72) % 72);
  const a = n(ix, iy);
  const b = n(ix + 1, iy);
  const c = n(ix, iy + 1);
  const d = n(ix + 1, iy + 1);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Target relative stiffness of a pocket for this phantom (normal plugs vary ±5%). */
export function pocketTarget(p: PhantomConfig, id: PocketId): number {
  const kind = p.contents[id];
  if (kind === "normal") return 1 + 0.025 * hashNormal(p.seed, 900 + id);
  return CONTENT_REL[kind];
}

/** True (noise-free except spatial spread) relative stiffness of the wall at (x, theta). */
export function trueRelStiffness(p: PhantomConfig, x: number, theta: number): number {
  let rel = 1;
  for (const pk of POCKETS) {
    const w = pocketWeight(surfaceDistance(x, theta, pk.x, pk.theta), pk.diameter);
    if (w <= 0) continue;
    const target = pocketTarget(p, pk.id);
    // Blend in log space so hard and soft fall off symmetrically.
    rel *= Math.exp(w * Math.log(target));
  }
  return rel * (1 + p.spread * spreadField(p.seed, x, theta));
}

export function phantomWith(contents: Partial<GroundTruth>, base: PhantomConfig = DEFAULT_PHANTOM): PhantomConfig {
  return { ...base, contents: { ...base.contents, ...contents } };
}
