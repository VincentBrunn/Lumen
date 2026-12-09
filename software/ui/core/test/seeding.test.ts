// B1 (task 02b): every test file runs its properties on FC_SEED, not on a fresh random seed.
// Deliberately imports neither ./setup nor ./helpers: the seed must come from vitest's setup file
// (vitest.config.ts), which is what files like detection.test.ts and simulator.test.ts rely on.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
/** Same default as test/setup.ts. */
const expected = Number(env.FC_SEED ?? 20261124);

describe("fast-check seeding", () => {
  it("the global seed is FC_SEED in a file that imports no test helpers", () => {
    expect(fc.readConfigureGlobal().seed).toBe(expected);
  });

  it("unseeded sampling follows that seed (so runs repeat across processes)", () => {
    expect(fc.sample(fc.integer(), 5)).toEqual(fc.sample(fc.integer(), { numRuns: 5, seed: expected }));
  });
});
