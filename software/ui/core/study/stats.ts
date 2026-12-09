// Task 02b B3: small, deterministic statistics helpers for the study analysis.
// SIMULATION ONLY. Quantiles and means come from d3-array; resampling with replacement and the
// binomial distribution from simple-statistics; the random stream from d3-random's seeded LCG,
// so every interval is reproducible bit for bit. Nothing here reads the
// clock or Math.random. What is written here by hand: the Wilson score formula (no maintained,
// widely used package offers it; checked against published values in test/study-analysis.test.ts)
// and the loops that call the library pieces.
//
// Nothing here rounds. Every statistic is returned (and written to analysis.json) at full double
// precision and is rounded once, where it is printed (report.ts `fmt`, the tables, the figures).
// Rounding here and again for display put a few printed numbers off by one in the last digit
// (review round 1: 7.9149 → 7.915 → "7.92").
import { mean, median, quantileSorted } from "d3-array";
import { randomLcg } from "d3-random";
import { binomialDistribution, sampleWithReplacement } from "simple-statistics";

const fin = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : v);

/** 32-bit FNV-1a of a string: a stable per-estimate seed, independent of computation order. */
export function hashSeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 2 ** 32;
}

export type Prop = { k: number; n: number; rate: number | null; lo: number | null; hi: number | null };

/**
 * Proportion with a 95 % Wilson score interval (sensible at 0/n and n/n, unlike the Wald interval).
 * The interval assumes n independent observations. Do not feed it counts pooled over conditions
 * that reuse the same walls: use `tally` for those (review round 1).
 */
export function wilson(k: number, n: number, z = 1.959964): Prop {
  if (n === 0) return { k, n, rate: null, lo: null, hi: null };
  const p = k / n;
  const den = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { k, n, rate: p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/** A count out of a total with its share and NO interval: for design-weighted pools whose
 *  observations are not independent (conditions sharing walls and simulations). */
export type Tally = { k: number; n: number; rate: number | null };
export const tally = (k: number, n: number): Tally => ({ k, n, rate: n ? k / n : null });

export type Summary = {
  n: number;
  mean: number | null;
  median: number | null;
  p05: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
};

export function summary(values: number[]): Summary {
  const v = values.filter((x) => Number.isFinite(x)).toSorted((a, b) => a - b);
  if (!v.length) return { n: 0, mean: null, median: null, p05: null, p95: null, min: null, max: null };
  return {
    n: v.length,
    mean: mean(v)!,
    median: median(v)!,
    p05: quantileSorted(v, 0.05)!,
    p95: quantileSorted(v, 0.95)!,
    min: v[0],
    max: v[v.length - 1],
  };
}

/**
 * `n` is the number of observations resampled. `degenerate` is true when every observation is
 * equal (or n = 1): each resample then gives the same value, so lo = hi = est and the "interval"
 * says nothing about the rate behind the data. The report never prints such a pair as a 95 % CI
 * (report.ts `CI`, `faCell`).
 */
export type CI = { est: number | null; lo: number | null; hi: number | null; B: number; n: number; degenerate: boolean };

/** Resamples per bootstrap interval. */
export const BOOTSTRAP_B = 10_000;

const bootCache = new Map<string, CI>();

/**
 * Percentile bootstrap 95 % interval of the mean, B = 10,000 resamples.
 *
 * Seeded from the data itself (FNV-1a of the sorted values), and the sorted values are what is
 * resampled, so the same set of numbers always gets the same interval wherever it appears in the
 * analysis. Review round 2: the seed used to come from a per-estimate key, so one vector reported
 * under two names (raster false alarms and raster softer false alarms where there were no stiffer
 * ones) was printed with two different intervals. The limits still carry Monte Carlo error: with
 * 30 counts per cell a limit can move by about one step of the mean (1/30) between seeds, which is
 * why B was raised from 2,000 and why the report says so.
 */
export function bootstrap(values: number[], B = BOOTSTRAP_B): CI {
  const v = values.filter((x) => Number.isFinite(x)).toSorted((a, b) => a - b);
  if (!v.length) return { est: null, lo: null, hi: null, B, n: 0, degenerate: true };
  const est = mean(v)!;
  // Every resample of a constant sample is that constant: no need to draw.
  if (v[0] === v[v.length - 1]) return { est: fin(est), lo: fin(est), hi: fin(est), B, n: v.length, degenerate: true };
  const key = `${B}|${v.join(",")}`;
  const hit = bootCache.get(key);
  if (hit) return { ...hit };
  const rng = randomLcg(hashSeed(key));
  const stats: number[] = new Array(B);
  for (let b = 0; b < B; b++) stats[b] = mean(sampleWithReplacement(v, v.length, rng))!;
  stats.sort((a, b) => a - b);
  const out: CI = { est: fin(est), lo: fin(quantileSorted(stats, 0.025)!), hi: fin(quantileSorted(stats, 0.975)!), B, n: v.length, degenerate: false };
  bootCache.set(key, out);
  return { ...out };
}

/**
 * Exact McNemar (sign) test for paired yes/no outcomes: `b` pairs where only the first is a hit,
 * `c` pairs where only the second is. Two-sided p under "either direction is equally likely",
 * from the Binomial(b + c, ½) distribution (simple-statistics `binomialDistribution`).
 * null when there are no discordant pairs.
 */
export function mcnemarExact(b: number, c: number): number | null {
  const n = b + c;
  if (n === 0) return null;
  const pmf = binomialDistribution(n, 0.5);
  if (!pmf) throw new Error(`mcnemarExact: no binomial distribution for n = ${n}`);
  let tail = 0;
  for (let i = 0; i <= Math.min(b, c); i++) tail += pmf[i] ?? 0;
  return Math.min(1, 2 * tail);
}
