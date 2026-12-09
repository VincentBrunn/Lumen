// Coordinates: x = axial mm (0 at home, positive deeper), theta = degrees from +Y toward +Z.
// Unrolled map: horizontal x, vertical theta. Cylinder: (x, r cos th, r sin th).

export const WALL_RADIUS_MM = 38.45;
export const TRAVEL_MM = 150;

export const deg2rad = (d: number) => (d * Math.PI) / 180;

/** Normalise an angle to [0, 360). */
export function wrapDeg(th: number): number {
  const w = th % 360;
  return w < 0 ? w + 360 : w;
}

/** Signed smallest angular difference b - a in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = wrapDeg(b) - wrapDeg(a);
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Arc length on the wall for an angle in degrees. */
export const arcMm = (deg: number, r = WALL_RADIUS_MM) => (deg2rad(deg) * r);

/** Distance along the wall surface between two (x, theta) points, mm. */
export function surfaceDistance(x1: number, th1: number, x2: number, th2: number, r = WALL_RADIUS_MM) {
  const dx = x2 - x1;
  const ds = arcMm(angleDiff(th1, th2), r);
  return Math.hypot(dx, ds);
}

/** 3D point on the cylinder wall. Axis along +X. */
export function cylinderPoint(x: number, theta: number, r = WALL_RADIUS_MM): [number, number, number] {
  const t = deg2rad(theta);
  return [x, r * Math.cos(t), r * Math.sin(t)];
}

/** Circular mean of angles (deg), optional weights. */
export function circularMean(angles: number[], weights?: number[]): number {
  let s = 0;
  let c = 0;
  angles.forEach((a, i) => {
    const w = weights ? weights[i] : 1;
    s += w * Math.sin(deg2rad(a));
    c += w * Math.cos(deg2rad(a));
  });
  return wrapDeg((Math.atan2(s, c) * 180) / Math.PI);
}

export const isFullTurn = (r: { th0: number; th1: number }) => r.th1 - r.th0 >= 360 - 1e-9;

/** Lattice values from a to b with step, inclusive of b unless `exclusiveEnd`. */
export function lattice(a: number, b: number, step: number, exclusiveEnd = false): number[] {
  const out: number[] = [];
  const n = Math.floor((b - a) / step + 1e-9);
  for (let i = 0; i <= n; i++) {
    const v = +(a + i * step).toFixed(6);
    if (exclusiveEnd && v >= b - 1e-9) break;
    out.push(v);
  }
  return out;
}

/** Cell rectangle for a press drawn on the unrolled map. Theta may extend past 0/360; callers wrap. */
export type CellRect = { x0: number; x1: number; th0: number; th1: number };

export function cellRect(x: number, theta: number, step: { dx: number; dth: number }): CellRect {
  return { x0: x - step.dx / 2, x1: x + step.dx / 2, th0: theta - step.dth / 2, th1: theta + step.dth / 2 };
}

/** Is (x, theta) inside a region (theta handled for full turns and sectors within 0..360+). */
export function inRegion(x: number, theta: number, r: { x0: number; x1: number; th0: number; th1: number }, pad = 0) {
  if (x < r.x0 - pad || x > r.x1 + pad) return false;
  if (isFullTurn(r)) return true;
  // Sector: compare in the sector's own frame.
  const rel = wrapDeg(theta - r.th0);
  const span = r.th1 - r.th0;
  return rel <= span + pad || rel >= 360 - pad;
}
