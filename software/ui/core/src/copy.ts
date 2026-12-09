// Copy rules in one place (project rule 3, docs/ui-brief.md "Content rules").
import type { Finding, StiffClass } from "./types";

export const FOOTER_TEXT = "Student prototype, not a medical device. Force is uncalibrated and shown in nominal N.";
export const SIM_BADGE = "Simulated data";

export const CLASS_LABEL: Record<StiffClass, string> = {
  stiffer: "Stiffer than normal",
  normal: "Normal",
  softer: "Softer than normal",
};

/** Text glyph that pairs with colour so class never depends on colour alone. */
export const CLASS_GLYPH: Record<StiffClass, string> = { stiffer: "+", normal: "·", softer: "−" };

export const findingTitle = (f: Finding) => `Suspected inclusion, ${f.cls === "stiffer" ? "stiffer" : "softer"} than normal`;

export const PHASE_LABEL: Record<string, string> = {
  idle: "Ready",
  coarse: "Coarse pass",
  refining: "Refining",
  raster: "Raster",
  paused: "Paused",
  complete: "Complete",
  stopped: "Stopped early",
  error: "Error",
};

export const SCREENS = [
  { id: "connect", label: "Device" },
  { id: "demo", label: "Demo" },
  { id: "setup", label: "Scan setup" },
  { id: "live", label: "Live scan" },
  { id: "results", label: "Results" },
  { id: "trials", label: "Trials" },
  { id: "settings", label: "Settings" },
] as const;
export type ScreenId = (typeof SCREENS)[number]["id"];

export const fmt = {
  mm: (v: number, d = 1) => `${v.toFixed(d)} mm`,
  deg: (v: number, d = 0) => `${v.toFixed(d)}°`,
  n: (v: number, d = 2) => `${v.toFixed(d)} N`,
  min: (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`),
  minutes: (m: number) => `${m < 10 ? m.toFixed(1) : Math.round(m)} min`,
  int: (v: number) => new Intl.NumberFormat("en-US").format(Math.round(v)),
  date: (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)),
};
