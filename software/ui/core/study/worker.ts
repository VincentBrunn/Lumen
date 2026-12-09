// Task 02b B2: piscina worker. One task = one simulation unit (pure; see measure.ts).
import { runUnit, type UnitInput, type UnitOutput } from "./measure";

export default function work(u: UnitInput): UnitOutput {
  return runUnit(u);
}
