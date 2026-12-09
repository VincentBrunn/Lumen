// Shared builders for the B1 test files (task 02b). Not a test file itself.
import { makeRng, wrapDeg } from "../src/index";
import type { PassKind, Press, Sample, StiffClass } from "../src/types";

// fast-check's global seed (FC_SEED) is set for every test file in setup.ts, not here.

/** Plan-point key, same rounding as the planner's own de-duplication. */
export const key = (x: number, th: number) => `${x.toFixed(2)}|${wrapDeg(th).toFixed(2)}`;

/** A press with only the fields the planner, metrics and clustering read. */
export function mkPress(
  id: number,
  x: number,
  theta: number,
  pass: PassKind,
  o: { stiffness?: number; rel?: number; cls?: StiffClass } = {},
): Press {
  return {
    id,
    t0: id * 1000,
    x,
    theta,
    pass,
    samples: [],
    contactDepth: 1.3,
    maxDepth: 4,
    peakForce: 3,
    hitLimit: "depth",
    stiffness: o.stiffness ?? 1,
    relStiffness: o.rel ?? (o.cls === "stiffer" ? 2.5 : o.cls === "softer" ? 0.5 : 1),
    cls: o.cls ?? "normal",
  };
}

/**
 * Synthetic press with a purely linear wall: F = k (d - gap) past contact, plus Gaussian force
 * noise. Steps match the simulator's (approach 0.075 mm, press 0.0625 mm per 12.5 ms sample).
 */
export function linearSamples(o: {
  k: number;
  gap: number;
  maxDepth: number;
  sigma?: number;
  seed?: number;
  /** Optional slope used past `kinkAt` mm (to check the fit window ignores it). */
  k2?: number;
  kinkAt?: number;
  /** Optional slope used below `lowAt` mm past contact. */
  k0?: number;
  lowAt?: number;
}): Sample[] {
  const rng = makeRng(o.seed ?? 1);
  const out: Sample[] = [];
  let d = 0;
  let t = 0;
  for (let i = 0; i < 4000; i++) {
    const p = d - o.gap;
    let f = 0;
    if (p > 0) {
      if (o.k0 !== undefined && o.lowAt !== undefined && p < o.lowAt) f = o.k0 * p;
      else if (o.k2 !== undefined && o.kinkAt !== undefined && p > o.kinkAt) f = o.k * o.kinkAt + o.k2 * (p - o.kinkAt);
      else f = o.k * p;
    }
    f += o.sigma ? rng.normal(0, o.sigma) : 0;
    out.push({ t: Math.round(t), d: +d.toFixed(4), f: +f.toFixed(4) });
    if (p >= o.maxDepth) break;
    d += p > 0 ? 0.0625 : 0.075;
    t += 12.5;
  }
  return out;
}

/** Resolve after `ms` of wall-clock time (lets timer-driven simulator waits run). */
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Poll until `pred` holds, or throw after `timeoutMs`. */
export async function until(pred: () => boolean, timeoutMs = 5000, what = "condition") {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(1);
  }
}
