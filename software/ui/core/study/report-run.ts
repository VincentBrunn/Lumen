// Task 02b B3: analysis, figures and report from the study data. SIMULATION ONLY.
//
//   npm run study:report -w @pm/core            # reads docs/study/data, writes:
//     docs/study/data/analysis/analysis.json     every number the report uses
//     docs/study/data/analysis/conditions.csv    one row per experiment × region × condition
//     docs/study/figures/*.svg, *.png            figures (SVG is byte-identical on re-run)
//     docs/study/figures/slides/*                one panel per file for the two-panel figures
//     docs/study/REPORT.md                       rendered from study/report-template.txt
//
// Deterministic: no clock, seeded bootstrap. The PNGs depend on the machine's system fonts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { csvFormat } from "d3-dsv";
import { analyze } from "./analyze";
import { renderFigures } from "./figures";
import { renderReport } from "./report";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const dataDir = resolve(repo, "docs/study/data");
const outDir = resolve(dataDir, "analysis");
const figDir = resolve(repo, "docs/study/figures");
const log = (s: string) => process.stderr.write(s + "\n");

const t0 = performance.now();
const { A, conditions } = analyze(dataDir);
mkdirSync(outDir, { recursive: true });
const json = JSON.stringify(A, null, 1) + "\n";
writeFileSync(resolve(outDir, "analysis.json"), json);
writeFileSync(resolve(outDir, "conditions.csv"), csvFormat(conditions) + "\n");
log(`analysis: ${A.counts.tasks} tasks, ${A.counts.conditions} conditions (${((performance.now() - t0) / 1000).toFixed(1)} s)`);

mkdirSync(figDir, { recursive: true });
const figs = renderFigures(A, figDir);
log(`figures: ${figs.map((f) => f.name).join(", ")}`);

// Render the report from the JSON as written, so every number in it is read back from the file.
const written = JSON.parse(readFileSync(resolve(outDir, "analysis.json"), "utf8"));
const template = readFileSync(resolve(here, "report-template.txt"), "utf8");
const report = renderReport(template, written, figs);
writeFileSync(resolve(repo, "docs/study/REPORT.md"), report.text);
log(`report: ${report.placeholders} values filled from analysis.json`);
