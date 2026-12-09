// One press: synthesise samples (simulator) and analyse samples (simulator and device alike).
import type { Rng } from "./rng";
import { trueRelStiffness } from "./phantom";
import type { Limits, PhantomConfig, PressRaw, Sample } from "./types";

export const SAMPLE_HZ = 80;
export const CONTACT_THRESHOLD_N = 0.05;

/** Timing model (est.) used by the simulator and by the planner's time estimates. */
export const TIMING = {
  approachMmS: 6,
  pressMmS: 5,
  retractS: 0.35,
  tareS: 0.2,
  settleS: 0.15,
  advMmS: 15,
  rotDegS: 120,
};

/** Force model: F = k d (1 + 0.15 d), d = depth past contact. */
export const forceAt = (k: number, d: number) => k * d * (1 + 0.15 * d);

/** Synthesise one press at (x, theta). `index` drives slow drift (foam creep). */
export function simulatePress(
  phantom: PhantomConfig,
  x: number,
  theta: number,
  index: number,
  limits: Limits,
  rng: Rng,
): PressRaw {
  const rel = trueRelStiffness(phantom, x, theta);
  const drift = 1 + phantom.driftPer100 * (index / 100);
  const k = phantom.kNormal * rel * drift * (1 + rng.normal(0, phantom.noise));
  const gap = 1.0 + rng.uniform(0, 0.6);
  const dt = 1000 / SAMPLE_HZ;
  const samples: Sample[] = [];
  let t = 0;
  let d = 0;
  let hitLimit: "depth" | "force" = "depth";
  let peak = 0;
  // Approach then press; one sample per HX711 conversion.
  for (let guard = 0; guard < 2000; guard++) {
    const p = d - gap;
    const fTrue = p > 0 ? forceAt(k, p) : 0;
    const f = Math.max(-0.03, fTrue + rng.normal(0, phantom.forceNoise));
    samples.push({ t: Math.round(t), d: +d.toFixed(4), f: +f.toFixed(4) });
    peak = Math.max(peak, f);
    if (p >= limits.maxDepth) {
      hitLimit = "depth";
      break;
    }
    if (fTrue >= limits.maxForce) {
      hitLimit = "force";
      break;
    }
    const v = p > 0 ? TIMING.pressMmS : TIMING.approachMmS;
    d += (v * dt) / 1000;
    t += dt;
  }
  const a = analyzeSamples(samples);
  return { samples, contactDepth: a.contactDepth, maxDepth: a.maxDepth, peakForce: +peak.toFixed(4), hitLimit };
}

/** Least-squares slope of y on x. */
export function lsqSlope(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return NaN;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const den = n * sxx - sx * sx;
  return den === 0 ? NaN : (n * sxy - sx * sy) / den;
}

/** Contact depth, depth past contact and stiffness from raw samples. */
export function analyzeSamples(samples: Sample[]) {
  const ci = samples.findIndex((s) => s.f > CONTACT_THRESHOLD_N);
  const contactDepth = ci >= 0 ? samples[Math.max(0, ci - 1)].d : samples.at(-1)?.d ?? 0;
  const last = samples.at(-1);
  const maxDepth = last ? Math.max(0, last.d - contactDepth) : 0;
  const past = samples.filter((s) => s.d - contactDepth > 0).map((s) => ({ p: s.d - contactDepth, f: s.f }));
  let win = past.filter((s) => s.p >= 1 && s.p <= 3);
  if (win.length < 4) win = past.filter((s) => s.p >= 0.25 * maxDepth);
  const stiffness = win.length >= 2 ? lsqSlope(win.map((s) => s.p), win.map((s) => s.f)) : NaN;
  return { contactDepth: +contactDepth.toFixed(3), maxDepth: +maxDepth.toFixed(3), stiffness };
}

/**
 * The stiffness fit behind analyzeSamples, with its details for display: the depth window used,
 * slope k (N/mm), intercept, R² and residual noise (RMS, N). Input is depth past contact vs force.
 */
export function fitCurve(points: { p: number; f: number }[]) {
  const past = points.filter((s) => s.p > 0);
  const maxDepth = past.length ? Math.max(...past.map((s) => s.p)) : 0;
  let win = past.filter((s) => s.p >= 1 && s.p <= 3);
  if (win.length < 4) win = past.filter((s) => s.p >= 0.25 * maxDepth);
  const n = win.length;
  if (n < 2) return null;
  const xs = win.map((s) => s.p);
  const ys = win.map((s) => s.f);
  const k = lsqSlope(xs, ys);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const b = my - k * mx;
  const ssRes = win.reduce((a, s) => a + (s.f - (k * s.p + b)) ** 2, 0);
  const ssTot = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  return { d0: Math.min(...xs), d1: Math.max(...xs), k, intercept: b, r2: ssTot > 0 ? 1 - ssRes / ssTot : NaN, noise: Math.sqrt(ssRes / Math.max(1, n - 2)), n };
}

/** Points for plotting a force–depth curve: depth past contact (mm) vs force (N). */
export function curvePoints(samples: Sample[], contactDepth: number): { p: number; f: number }[] {
  return samples.map((s) => ({ p: +(s.d - contactDepth).toFixed(3), f: s.f })).filter((s) => s.p >= -0.6);
}

/** Duration (s) of a press with given contact gap and travel past contact. */
export function pressDurationS(gap: number, past: number) {
  return gap / TIMING.approachMmS + past / TIMING.pressMmS + TIMING.retractS + TIMING.tareS;
}

/** Move duration (s) between two points; axes move together. */
export function moveDurationS(from: { x: number; theta: number }, to: { x: number; theta: number }) {
  const adv = Math.abs(to.x - from.x) / TIMING.advMmS;
  const rot = Math.abs(to.theta - from.theta) / TIMING.rotDegS; // rotation unwinds: no wrap shortcut
  return Math.max(adv, rot) + TIMING.settleS;
}
