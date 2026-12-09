// Task 02b B2: from design tasks to simulation units, and from unit results to tidy tables.
// SIMULATION ONLY. Pure and synchronous: the runner (run.ts) only adds worker threads and file I/O,
// so everything that decides the bytes written is here and is unit-tested.
import { csvFormat } from "d3-dsv";
import type { Condition, Task } from "./design";
import { SHARE_FLAG, rasterKey, variantKey, type ModeMetrics, type UnitInput, type UnitOutput } from "./measure";

/** One simulation unit: one raster run plus every adaptive variant that shares its wall and seed. */
export type Unit = UnitInput & { key: string; variantKeys: string[] };

/**
 * Group tasks into units. Tasks from different experiments that need the same simulation share
 * it (every run is a pure function of its condition and seed, so this only saves time).
 * Unit order and variant order are the order of first appearance in the task list.
 */
export function planUnits(tasks: Task[]): { units: Unit[]; taskUnit: { unit: number; variant: number }[] } {
  const byKey = new Map<string, number>();
  const units: Unit[] = [];
  const taskUnit = tasks.map((t) => {
    const key = rasterKey(t.c, t.seed);
    let ui = byKey.get(key);
    if (ui === undefined) {
      ui = units.length;
      byKey.set(key, ui);
      units.push({ key, seed: t.seed, c: t.c, variants: [], variantKeys: [] });
    }
    const u = units[ui];
    const vk = variantKey(t.c);
    let vi = u.variantKeys.indexOf(vk);
    if (vi < 0) {
      vi = u.variants.length;
      u.variantKeys.push(vk);
      u.variants.push(t.c);
    }
    return { unit: ui, variant: vi };
  });
  return { units, taskUnit };
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** Columns that describe a task's condition, in the order written. */
const conditionRow = (t: Task, id: string) => {
  const c: Condition = t.c;
  return {
    task_id: id,
    experiment: t.experiment,
    condition: t.condition,
    region: c.region,
    contents: c.contents,
    spread_mult: c.spreadMult,
    noise_mult: c.noiseMult,
    drift: c.drift,
    stiffer_threshold: c.stiffer,
    softer_threshold: c.softer,
    margin: c.margin,
    coarse: c.coarse,
    hard_rel: c.hardRel,
    soft_rel: c.softRel,
    diameter_mm: c.diameter,
    shift_x_mm: c.shiftX,
    shift_theta_deg: c.shiftTheta,
    seed: t.seed,
  };
};

const runRow = (id: string, mode: "adaptive" | "raster", simId: string, m: ModeMetrics) => {
  const { pockets: _pockets, ...rest } = m;
  return { task_id: id, mode, sim_id: simId, ...rest, share_flag: m.abnormal_share > SHARE_FLAG };
};

export type Tables = {
  tasks: Record<string, unknown>[];
  runs: Record<string, unknown>[];
  pairs: Record<string, unknown>[];
  pockets: Record<string, unknown>[];
};

/** Build the four tidy tables from tasks and their units' results. */
export function buildTables(tasks: Task[], taskUnit: { unit: number; variant: number }[], results: UnitOutput[]): Tables {
  const w = String(tasks.length).length;
  const uw = String(results.length).length;
  const out: Tables = { tasks: [], runs: [], pairs: [], pockets: [] };
  tasks.forEach((t, i) => {
    const id = `t${pad(i + 1, w)}`;
    const { unit, variant } = taskUnit[i];
    const res = results[unit];
    const v = res.variants[variant];
    const rasterSim = `r${pad(unit + 1, uw)}`;
    const adaptiveSim = `a${pad(unit + 1, uw)}.${variant + 1}`;
    out.tasks.push(conditionRow(t, id));
    out.runs.push(runRow(id, "adaptive", adaptiveSim, v.adaptive), runRow(id, "raster", rasterSim, res.raster));
    out.pairs.push({
      task_id: id,
      presses_adaptive: v.adaptive.presses,
      presses_raster: res.raster.presses,
      minutes_adaptive: v.adaptive.minutes,
      minutes_raster: res.raster.minutes,
      ...v.pair,
    });
    for (const [mode, m] of [["adaptive", v.adaptive], ["raster", res.raster]] as const)
      for (const p of m.pockets) out.pockets.push({ task_id: id, mode, ...p });
  });
  return out;
}

/** Every row of a table must have the same keys in the same order (tidy, and d3-dsv's header). */
function columnsOf(rows: Record<string, unknown>[], name: string): string[] {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  for (const r of rows) {
    const k = Object.keys(r);
    if (k.length !== cols.length || k.some((c, i) => c !== cols[i])) throw new Error(`${name}: row columns differ from the header`);
  }
  return cols;
}

/** CSV text: d3-dsv quoting, empty cell for null, `\n` line ends, trailing newline. */
export function toCsv(rows: Record<string, unknown>[], name: string): string {
  const cols = columnsOf(rows, name);
  const clean = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] === null || r[c] === undefined ? "" : String(r[c])])));
  return csvFormat(clean, cols) + "\n";
}
