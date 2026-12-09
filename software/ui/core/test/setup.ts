// Vitest setup file (see ../vitest.config.ts): runs before every test file, in that file's worker.
import fc from "fast-check";

/**
 * Property tests are seeded so `npm test` is reproducible. Override with FC_SEED=<n> to explore
 * other inputs; a failing seed and path are printed by fast-check and can be replayed.
 *
 * This lives in a setup file, not in helpers.ts, because vitest isolates each test file: a file
 * that never imports helpers would otherwise run its properties on a fresh random seed.
 * `seeding.test.ts` checks that every file sees this seed.
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export const FC_SEED = Number(env.FC_SEED ?? 20261124);
fc.configureGlobal({ seed: FC_SEED });
