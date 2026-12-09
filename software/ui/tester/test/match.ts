// Subset match for the shared fixtures, the same rules as `jsonMatch` in firmware/lib/pm_testkit/src/pm_testkit.h
// (docs/bench/protocol.md section 6):
//  - object: every key in the pattern must exist in the actual value and match (extra keys are fine);
//  - "*": the key must exist, any value;
//  - numbers: equal within 0.02;
//  - arrays: same length, element by element;
//  - null matches only null; everything else must be equal.
export function jsonMatch(pat: unknown, act: unknown): boolean {
  if (pat === "*") return act !== undefined;
  if (act === undefined) return false;
  if (pat === null) return act === null;
  if (Array.isArray(pat)) {
    if (!Array.isArray(act) || act.length !== pat.length) return false;
    return pat.every((p, i) => jsonMatch(p, act[i]));
  }
  if (typeof pat === "object") {
    if (!act || typeof act !== "object" || Array.isArray(act)) return false;
    return Object.entries(pat as Record<string, unknown>).every(([k, v]) => jsonMatch(v, (act as Record<string, unknown>)[k]));
  }
  if (typeof pat === "number") return typeof act === "number" && Math.abs(pat - act) <= 0.02;
  return pat === act;
}
