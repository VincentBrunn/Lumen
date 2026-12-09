// Test ring (12/7): full 360° rings at one or more axial positions, raster, tare before every press.
import { COUNTS_PER_N } from "./datasource/ble";
import type { Grid, Limits, Region } from "./types";

export type RingSetup = {
  /** Axial position of the first ring, mm from home. */
  x: number;
  /** Number of rings: 1 = one ring; 2 = one ring, advance once, the next ring. */
  rings: number;
  /** Advance between rings, mm. */
  step: number;
  /** Angle between presses, degrees. */
  dth: number;
  /** Press stops at this load (load-cell counts from tare). */
  forceCounts: number;
  /** Press stops this far past first contact, mm. */
  depthMm: number;
  /** Jog speeds sent to the board before the ring starts. */
  advSpeed: number;
  rotSpeed: number;
  /** Servo push/retract speed: offset from neutral, µs. */
  servoUs: number;
};

export const DEFAULT_RING: RingSetup = { x: 20, rings: 2, step: 10, dth: 30, forceCounts: 30000, depthMm: 4, advSpeed: 6, rotSpeed: 30, servoUs: 100 };

export const ringRegion = (r: RingSetup): Region => ({ x0: r.x, x1: r.x + r.step * (Math.max(1, r.rings) - 1), th0: 0, th1: 360 });
export const ringGrid = (r: RingSetup): Grid => ({ coarse: { dx: r.step, dth: r.dth }, fine: { dx: r.step, dth: r.dth } });
export const ringLimits = (r: RingSetup): Limits => ({ maxDepth: r.depthMm, maxForce: r.forceCounts / COUNTS_PER_N });
/** Presses in a test ring. */
export const ringPresses = (r: RingSetup) => Math.max(1, r.rings) * Math.round(360 / r.dth);
/** Rough time: per press rotate + tare + push + retract (~1.5 s at 100 µs), per new ring the unwind and advance. */
export function ringEstimate(r: RingSetup) {
  const presses = ringPresses(r);
  const perPress = r.dth / r.rotSpeed + 0.6 + 1.5 * (100 / Math.max(20, r.servoUs));
  const perRing = (360 - r.dth) / r.rotSpeed + r.step / r.advSpeed;
  return { presses, minutes: (presses * perPress + (Math.max(1, r.rings) - 1) * perRing) / 60 };
}

