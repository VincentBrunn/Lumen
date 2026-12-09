// CSV and JSON export of runs.
import type { Run } from "./types";

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per press. Force is nominal N (uncalibrated). */
export function runToCSV(run: Run): string {
  const head = ["press_id", "t0_ms", "x_mm", "theta_deg", "pass", "contact_depth_mm", "max_depth_mm", "peak_force_N_nominal", "hit_limit", "stiffness_N_per_mm_nominal", "rel_stiffness", "class"];
  const rows = run.presses.map((p) =>
    [p.id, p.t0, p.x, p.theta, p.pass, p.contactDepth, p.maxDepth, p.peakForce, p.hitLimit, p.stiffness, p.relStiffness, p.cls].map(csvCell).join(","),
  );
  const meta = [`# ${run.name}`, `# mode=${run.mode} source=${run.source} started=${run.startedAt}`, "# Student prototype, not a medical device. Force is uncalibrated (nominal N)."];
  return [...meta, head.join(","), ...rows].join("\n");
}

export const runToJSON = (run: Run) => JSON.stringify(run, null, 1);

export function safeFilename(s: string) {
  return s.replace(/[^a-z0-9-_]+/gi, "_").replace(/_+/g, "_").slice(0, 60);
}

/** Save text as a file in the browser. */
export function downloadText(filename: string, text: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const exportRunCSV = (run: Run) => downloadText(`${safeFilename(run.name)}.csv`, runToCSV(run), "text/csv");
export const exportRunJSON = (run: Run) => downloadText(`${safeFilename(run.name)}.json`, runToJSON(run), "application/json");
