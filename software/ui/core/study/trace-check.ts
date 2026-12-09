// Task 02b B3 gate: every number in docs/study/REPORT.md traces to a file in docs/study/data/.
// SIMULATION ONLY.
//
//   npm run study:trace -w @pm/core
//
// Collects every number in the data files (analysis/analysis.json, analysis/conditions.csv,
// study.json, README.md) in the forms the report prints (as is, 0–3 decimals, percent, thousands
// separators) and checks each number in the report against that set. Labels are skipped: a number
// glued to an ASCII letter (F1, Q7, A9, Fig. 3 is not glued but is listed below), heading anchors,
// link targets and code spans. A short allowlist covers numbers that are not results (the
// proposed hardware measurements in Q7), each with its reason. Exits 1 on any untraced number.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const data = resolve(repo, "docs/study/data");

/** Numbers in the report that are not results, with the reason. Kept short on purpose. */
const NOT_RESULTS: Record<string, string> = {
  "Q7 protocol: 20 repeated presses, 2/10/60 s intervals, 30 min log, 50 presses and 20 moves, 1 mm steps, 2 N":
    "proposed hardware measurements (what to do), not simulation results",
};
const ALLOWED_PROTOCOL = new Set(["20", "2", "10", "60", "30", "50", "1"]);

const forms = new Set<string>();
function addNumber(v: number) {
  if (!Number.isFinite(v)) return;
  const a = Math.abs(v);
  forms.add(String(a));
  for (let d = 0; d <= 3; d++) forms.add(a.toFixed(d));
  if (a <= 1) for (let d = 0; d <= 1; d++) forms.add((a * 100).toFixed(d));
}
function addText(s: string) {
  for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) addNumber(Number(m[0]));
}
/**
 * Interval limits are printed rounded outward (report.ts `floorTo` / `ceilTo`, review round 2), so
 * a lower limit (key `lo`) also traces in its rounded-down forms and an upper limit (key `hi`) in
 * its rounded-up forms. Only those two keys get the extra forms.
 */
function addLimit(v: number, up: boolean) {
  if (!Number.isFinite(v)) return;
  const r = (x: number, d: number) => Math.abs((up ? Math.ceil(x * 10 ** d - 1e-9) : Math.floor(x * 10 ** d + 1e-9)) / 10 ** d);
  for (let d = 0; d <= 3; d++) {
    forms.add(String(r(v, d)));
    forms.add(r(v, d).toFixed(d));
  }
  if (Math.abs(v) <= 1) for (let d = 0; d <= 1; d++) {
    forms.add(String(r(v * 100, d)));
    forms.add(r(v * 100, d).toFixed(d));
  }
}
function walk(x: unknown, key?: string) {
  if (typeof x === "number") {
    addNumber(x);
    if (key === "lo") addLimit(x, false);
    if (key === "hi") addLimit(x, true);
  } else if (typeof x === "string") addText(x);
  else if (Array.isArray(x)) x.forEach((v) => walk(v));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, k);
}

walk(JSON.parse(readFileSync(resolve(data, "analysis/analysis.json"), "utf8")));
walk(JSON.parse(readFileSync(resolve(data, "study.json"), "utf8")));
addText(readFileSync(resolve(data, "analysis/conditions.csv"), "utf8"));
addText(readFileSync(resolve(data, "README.md"), "utf8"));

const report = readFileSync(resolve(repo, "docs/study/REPORT.md"), "utf8");
const lines = report.split("\n");
const untraced: string[] = [];
const allowedUsed: string[] = [];
let checked = 0;
let inFence = false;
let inQ7 = false;
lines.forEach((raw, i) => {
  if (raw.startsWith("```")) {
    inFence = !inFence;
    return;
  }
  if (inFence || raw.startsWith("<!--") || raw.trimStart().startsWith("`npm") || /^\s*[-–]?\s*\[Q\d/.test(raw)) return;
  if (raw.startsWith("## ")) inQ7 = raw.startsWith("## Q7");
  const line = raw
    .replace(/\]\([^)]*\)/g, "]") // link targets
    .replace(/`[^`]*`/g, "") // code spans: paths, file names, identifiers
    .replace(/^#+ .*$/, "") // headings (labels only)
    .replace(/\b(?:Fig|Figures?|Figs?)\.? \d+(?: and \d+)?/g, "") // figure labels
    .replace(/\(\d+\)/g, ""); // enumerators like (1)
  for (const m of line.matchAll(/(?<![A-Za-z0-9_.])\d[\d,]*(?:\.\d+)?/g)) {
    const tok = m[0].replace(/,/g, "").replace(/\.$/, "");
    if (/^[A-Za-z]$/.test(line[(m.index ?? 0) + m[0].length] ?? "")) continue; // e.g. "4in", "02b"
    checked++;
    if (forms.has(tok)) continue;
    if (inQ7 && ALLOWED_PROTOCOL.has(tok)) {
      allowedUsed.push(`${i + 1}: ${tok}`);
      continue;
    }
    untraced.push(`line ${i + 1}: "${tok}" in: ${raw.trim().slice(0, 140)}`);
  }
});

process.stdout.write(`trace-check: ${checked} numbers in REPORT.md checked against docs/study/data/ (${forms.size} forms)\n`);
process.stdout.write(`allowed, not results (${Object.values(NOT_RESULTS)[0]}): ${allowedUsed.length}\n`);
if (untraced.length) {
  process.stdout.write(`UNTRACED (${untraced.length}):\n${untraced.join("\n")}\n`);
  process.exit(1);
}
process.stdout.write("every number traces to docs/study/data/\n");
