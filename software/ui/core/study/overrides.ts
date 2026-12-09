// Task 02b B2: inclusion strength, size and position without editing core source.
//
// The phantom reads two exported objects at call time: `CONTENT_REL` (relative stiffness of each
// kind of pocket contents) and `POCKETS[i]` (diameter and centre). Neither is a PhantomConfig
// field, so the only way to vary them without editing `ui/core/src` is to set them for the
// duration of one simulated run and restore them afterwards. The position override (review round
// 2) moves all five pocket centres rigidly by (shiftX mm, shiftTheta °): the offset between the
// phantom and the scan lattice, which every other experiment leaves at zero. Source files are untouched; the values are only
// changed in this process (or worker thread) and always restored in `finally`.
// `study-harness.test.ts` checks that defaults give exactly core's run and that restore works.
import { wrapDeg } from "../src/geometry";
import { CONTENT_REL, POCKETS } from "../src/phantom";

export type PhantomOverrides = { hardRel: number; softRel: number; diameter: number; /** Rigid shift of every pocket centre, mm and degrees (default 0). */ shiftX?: number; shiftTheta?: number };

export const DEFAULT_OVERRIDES: PhantomOverrides = { hardRel: CONTENT_REL.hard, softRel: CONTENT_REL.soft, diameter: POCKETS[0].diameter, shiftX: 0, shiftTheta: 0 };

const snapshot = () => JSON.stringify({ rel: CONTENT_REL, pockets: POCKETS.map((p) => [p.diameter, p.x, p.theta]) });
const PRISTINE = snapshot();

export function withOverrides<T>(o: PhantomOverrides, fn: () => T): T {
  if (snapshot() !== PRISTINE) throw new Error("phantom constants were not restored by an earlier run");
  const saved = { hard: CONTENT_REL.hard, soft: CONTENT_REL.soft, pockets: POCKETS.map((p) => ({ d: p.diameter, x: p.x, theta: p.theta })) };
  try {
    CONTENT_REL.hard = o.hardRel;
    CONTENT_REL.soft = o.softRel;
    for (const p of POCKETS) {
      p.diameter = o.diameter;
      p.x += o.shiftX ?? 0;
      p.theta = wrapDeg(p.theta + (o.shiftTheta ?? 0));
    }
    return fn();
  } finally {
    CONTENT_REL.hard = saved.hard;
    CONTENT_REL.soft = saved.soft;
    POCKETS.forEach((p, i) => {
      p.diameter = saved.pockets[i].d;
      p.x = saved.pockets[i].x;
      p.theta = saved.pockets[i].theta;
    });
  }
}

/** True when the phantom constants hold their source values. */
export const phantomPristine = () => snapshot() === PRISTINE;
