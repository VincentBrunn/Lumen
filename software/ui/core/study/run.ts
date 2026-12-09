// Task 02b B2: run the whole simulated study and write tidy CSV + JSON to docs/study/data/.
// SIMULATION ONLY.
//
//   npm run study -w @pm/core                 # full design, all cores but two
//   npm run study -w @pm/core -- --quick      # small smoke design into docs/study/data-quick/ (git-ignored)
//   npm run study -w @pm/core -- --workers 1  # single thread (same bytes)
//   npm run study -w @pm/core -- --out <dir>  # another output directory
//
// Every run is a pure function of its condition and seed, results are put back in task order, and
// nothing time- or machine-dependent goes into the files (no timestamps, no run time), so a re-run
// writes byte-identical files. Progress and timing go to stderr only.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Piscina } from "piscina";
import { DEFAULT_PHANTOM } from "../src/phantom";
import { DEFAULT_GRID } from "../src/planner";
import { DEFAULT_LIMITS, simulateRun } from "../src/simrun";
import { DEFAULT_THRESHOLDS, compareRuns } from "../src/metrics";
import { BASE, COARSE, DEFAULT_SEED, DOC, FINE, FULL_DESIGN, QUICK_DESIGN, REGIONS, buildDesign, type RegionName } from "./design";
import { SHARE_FLAG, STARTED_AT, type UnitOutput } from "./measure";
import { buildTables, planUnits, toCsv } from "./tables";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const quick = process.argv.includes("--quick");
const design = quick ? QUICK_DESIGN : FULL_DESIGN;
const outDir = resolve(arg("--out") ?? resolve(repo, quick ? "docs/study/data-quick" : "docs/study/data"));
const workers = Math.max(1, Number(arg("--workers") ?? Math.max(1, availableParallelism() - 2)));

/**
 * Numbers stated in docs/decisions.md ("Default phantom results"), taken with seed 571. Press
 * counts must match exactly. decisions.md gives minutes rounded (18, 67, 14, 45 to the minute;
 * 3.5 to a tenth), so minutes match when they are within half a minute, which is what rounding
 * to the minute allows.
 */
const DECISIONS: Partial<Record<RegionName, { adaptive: number; raster: number; adaptiveMin: number; rasterMin: number }>> = {
  full: { adaptive: 572, raster: 2232, adaptiveMin: 18, rasterMin: 67 },
  section: { adaptive: 452, raster: 1512, adaptiveMin: 14, rasterMin: 45 },
  // Open question 1 in decisions.md: "117 presses / 3.5 min" for the demo sector (adaptive).
  demo: { adaptive: 117, raster: NaN, adaptiveMin: 3.5, rasterMin: NaN },
};

const log = (s: string) => process.stderr.write(s + "\n");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const pkgVersion = (name: string) =>
  (JSON.parse(readFileSync(resolve(repo, "node_modules", name, "package.json"), "utf8")) as { version: string }).version;

async function main() {
  const t0 = performance.now();
  const tasks = buildDesign(design);
  const { units, taskUnit } = planUnits(tasks);
  log(`study: ${tasks.length} tasks → ${units.length} simulation units, ${workers} worker(s) → ${relative(repo, outDir)}`);

  const results: UnitOutput[] = new Array(units.length);
  if (workers === 1) {
    const { runUnit } = await import("./measure");
    units.forEach((u, i) => {
      results[i] = runUnit({ seed: u.seed, c: u.c, variants: u.variants });
      if ((i + 1) % 1000 === 0) log(`  ${i + 1} / ${units.length}`);
    });
  } else {
    const pool = new Piscina({ filename: resolve(here, "worker.ts"), maxThreads: workers, minThreads: workers });
    let done = 0;
    await Promise.all(
      units.map(async (u, i) => {
        results[i] = await pool.run({ seed: u.seed, c: u.c, variants: u.variants });
        if (++done % 1000 === 0) log(`  ${done} / ${units.length}`);
      }),
    );
    await pool.destroy();
  }
  const simS = (performance.now() - t0) / 1000;

  const tables = buildTables(tasks, taskUnit, results);
  const files: Record<string, string> = {
    "tasks.csv": toCsv(tables.tasks, "tasks"),
    "runs.csv": toCsv(tables.runs, "runs"),
    "pairs.csv": toCsv(tables.pairs, "pairs"),
    "pockets.csv": toCsv(tables.pockets, "pockets"),
  };

  // Reproduce check: the study's own path (margin copy, overrides, measure) against core's
  // simulateRun called exactly as the app does, and both against docs/decisions.md.
  const reproduce = (["full", "section", "demo"] as RegionName[]).map((region) => {
    const i = tasks.findIndex((t) => t.experiment === "reproduce" && t.c.region === region);
    const pair = tables.pairs[i];
    const cfg = (mode: "adaptive" | "raster") => ({
      mode,
      region: REGIONS[region],
      grid: DEFAULT_GRID,
      limits: DEFAULT_LIMITS,
      thresholds: DEFAULT_THRESHOLDS,
      groundTruth: DEFAULT_PHANTOM.contents,
    });
    const a = simulateRun(cfg("adaptive"), { startedAt: STARTED_AT });
    const r = simulateRun(cfg("raster"), { startedAt: STARTED_AT });
    const cmp = compareRuns(a, r);
    const core = {
      presses_adaptive: a.presses.length,
      presses_raster: r.presses.length,
      minutes_adaptive: +(a.duration_s / 60).toFixed(4),
      minutes_raster: +(r.duration_s / 60).toFixed(4),
      ratio: +cmp.ratio.toFixed(4),
      same_inclusions: cmp.sameInclusions,
      findings_adaptive: a.findings.length,
      findings_raster: r.findings.length,
    };
    const study = {
      presses_adaptive: pair.presses_adaptive,
      presses_raster: pair.presses_raster,
      minutes_adaptive: pair.minutes_adaptive,
      minutes_raster: pair.minutes_raster,
      ratio: pair.ratio,
      same_inclusions: pair.same_inclusions,
      findings_adaptive: tables.runs[2 * i].findings,
      findings_raster: tables.runs[2 * i + 1].findings,
    };
    const studyMatchesCore = JSON.stringify(core) === JSON.stringify(study);
    const doc = DECISIONS[region];
    const docMatch = doc
      ? core.presses_adaptive === doc.adaptive &&
        (Number.isNaN(doc.raster) || core.presses_raster === doc.raster) &&
        Math.abs(core.minutes_adaptive - doc.adaptiveMin) <= 0.5 &&
        (Number.isNaN(doc.rasterMin) || Math.abs(core.minutes_raster - doc.rasterMin) <= 0.5)
      : null;
    return { region, task_id: pair.task_id, core, study, study_matches_core: studyMatchesCore, decisions_md: doc ?? null, matches_decisions_md: docMatch };
  });
  for (const r of reproduce) {
    log(`  reproduce ${r.region}: adaptive ${r.core.presses_adaptive} / ${r.core.minutes_adaptive} min, raster ${r.core.presses_raster} / ${r.core.minutes_raster} min, ratio ${r.core.ratio}; study = core: ${r.study_matches_core}; matches decisions.md: ${r.matches_decisions_md}`);
  }

  const experiments = [...new Set(tasks.map((t) => t.experiment))].map((e) => {
    const ts = tasks.filter((t) => t.experiment === e);
    const conds = [...new Set(ts.map((t) => `${t.c.region}|${t.condition}`))];
    const per = conds.map((k) => ts.filter((t) => `${t.c.region}|${t.condition}` === k).length);
    return { experiment: e, tasks: ts.length, conditions: conds.length, seeds_per_condition: { min: Math.min(...per), max: Math.max(...per) } };
  });

  const manifest = {
    title: "Palpation Mapper: simulated validation study (task 02b, node B2)",
    simulation_only:
      "Every number in this directory comes from the simulated phantom in ui/core (est. parameters), not from hardware. It does not replace the n >= 10 hardware validation.",
    command: quick ? "npm run study -w @pm/core -- --quick" : "npm run study -w @pm/core",
    design: { ...design, started_at_constant: STARTED_AT, share_flag_threshold: SHARE_FLAG },
    baseline: { ...BASE, regions: REGIONS, coarse_grids: COARSE, fine_grid: FINE, documented_estimates: DOC, default_seed: DEFAULT_SEED, limits: DEFAULT_LIMITS },
    experiments,
    counts: { tasks: tasks.length, simulation_units: units.length, runs_rows: tables.runs.length, pockets_rows: tables.pockets.length },
    files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, { rows: text.split("\n").length - 2, sha256: sha256(text) }])),
    reproduce,
    environment: { node: process.version, d3_dsv: pkgVersion("d3-dsv"), piscina: pkgVersion("piscina") },
    notes: [
      "Raster and adaptive in one task share the phantom seed, so they scan the same wall (spread field and plug values): a comparison paired on the wall. Press noise comes from the same seeded stream in press order, so it is not matched position by position (only the first press coincides).",
      "Seeds are 1..n for every condition (common random numbers across conditions); contents_all uses one wall per combination (seed 10000 + index) for the full tube and the 100 mm section.",
      "sim_id identifies the simulation behind a row. Tasks that need the same simulation share it (for example, raster rows in the planner experiment repeat across margin and coarse grid); count distinct sim_id values, not rows, when pooling across experiments.",
      "Inclusion strength, pocket diameter and (alignment experiment) a rigid shift of all pocket centres are set by overriding CONTENT_REL and POCKETS[i] in memory for one run and restoring them (study/overrides.ts); no source file is edited.",
      "Outside the alignment experiment every pocket centre is at its planned position: on the fine lattice and, for the three planned lumps, within 3.4 mm of a default coarse press.",
      "The refine margin uses study/margin.ts, a copy of core's planner and simulateRun with the margin as a parameter; margin 1 reproduces core press for press (test/study-harness.test.ts).",
      "Force sensor noise stays at the documented 0.01 N in every condition; only wall spread and press noise are scaled.",
    ],
  };

  mkdirSync(outDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(resolve(outDir, name), text);
  writeFileSync(resolve(outDir, "study.json"), JSON.stringify(manifest, null, 2) + "\n");
  log(`study: wrote ${Object.keys(files).length + 1} files; simulation ${simS.toFixed(1)} s, total ${((performance.now() - t0) / 1000).toFixed(1)} s`);

  // Both halves of the B2 gate stop the run (exit 1): the study's own path against core, and core
  // against the numbers written in docs/decisions.md.
  if (reproduce.some((r) => !r.study_matches_core)) {
    log("study: ERROR the study's path disagrees with core simulateRun on the default phantom");
    process.exitCode = 1;
  }
  const offDoc = reproduce.filter((r) => r.matches_decisions_md === false);
  if (offDoc.length) {
    log(`study: ERROR the default phantom no longer reproduces docs/decisions.md (${offDoc.map((r) => r.region).join(", ")}): explain the difference or update the numbers`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
