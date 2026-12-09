// Diverging colour maps centred on normal wall (1.0×). Softer ← normal → stiffer.
// Maps come from d3-scale-chromatic (ColorBrewer, CVD-checked) except "vik" and "berlin",
// which use the official 256-step LUTs from Crameri's Scientific Colour Maps (crameri.ts). Stiffer = warm end.
import { interpolateBrBG, interpolatePuOr, interpolateRdBu } from "d3-scale-chromatic";
import { interpolateRgb } from "d3-interpolate";
import { BERLIN, VIK } from "./crameri";
import { rgb } from "d3-color";

/** Interpolate a packed-hex 256-step LUT. */
function lut(hex: string): (t: number) => string {
  const n = hex.length / 6;
  const cols = Array.from({ length: n }, (_, i) => "#" + hex.slice(i * 6, i * 6 + 6));
  return (t) => {
    const f = Math.min(1, Math.max(0, t)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    return interpolateRgb(cols[i], cols[i + 1])(f - i);
  };
}

export type ColormapId = "PuOr" | "RdBu" | "BrBG" | "berlin" | "vik";

export const COLORMAPS: Record<ColormapId, { label: string; interp: (t: number) => string; centre: "light" | "dark"; note: string }> = {
  PuOr: { label: "Purple–orange", interp: (t) => interpolatePuOr(t), centre: "light", note: "ColorBrewer PuOr. Safe for deuteranopia and protanopia." },
  RdBu: { label: "Blue–red", interp: (t) => interpolateRdBu(1 - t), centre: "light", note: "ColorBrewer RdBu. Weaker under protanopia, and its red end reads as an alarm colour; not a default." },
  BrBG: { label: "Teal–brown", interp: (t) => interpolateBrBG(1 - t), centre: "light", note: "ColorBrewer BrBG. Safe for deuteranopia and protanopia." },
  vik: {
    label: "Vik (blue–beige–red)",
    // Crameri vik (perceptually uniform, CVD-safe): dark blue → light beige → dark red.
    interp: lut(VIK),
    centre: "light",
    note: "Crameri vik. Safe for deuteranopia and protanopia; ends are dark, so pair with glyphs in greyscale.",
  },
  berlin: {
    label: "Berlin (dark centre)",
    // Crameri berlin: light blue → near-black → light red.
    interp: lut(BERLIN),
    centre: "dark",
    note: "Crameri berlin, for dark themes. Safe for deuteranopia and protanopia.",
  },
};

/** Clamp range of the colour scale, as relative stiffness: 1/3× … 3×. */
export const REL_MIN = 1 / 3;
export const REL_MAX = 3;

/** Relative stiffness → [0,1] on a log scale; 0.5 = normal. */
export function relToT(rel: number): number {
  if (!Number.isFinite(rel) || rel <= 0) return 0.5;
  const t = 0.5 + Math.log(rel) / (2 * Math.log(REL_MAX));
  return Math.min(1, Math.max(0, t));
}

export function relColor(rel: number, map: ColormapId = "PuOr"): string {
  return COLORMAPS[map].interp(relToT(rel));
}

/** Pick black or white text for a background colour (WCAG relative luminance). */
export function onColor(bg: string): "#000000" | "#ffffff" {
  return relativeLuminance(bg) > 0.18 ? "#000000" : "#ffffff";
}

export function relativeLuminance(c: string): number {
  const { r, g, b } = rgb(c);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Legend ticks (relative stiffness) and their colours. */
export const LEGEND_TICKS = [1 / 3, 0.5, 0.7, 1, 1.5, 2, 3];

export function legendGradient(map: ColormapId = "PuOr", steps = 24): string {
  const stops = Array.from({ length: steps + 1 }, (_, i) => `${COLORMAPS[map].interp(i / steps)} ${((i / steps) * 100).toFixed(1)}%`);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

export const formatRel = (rel: number | undefined) => (rel === undefined || !Number.isFinite(rel) ? "–" : `${rel.toFixed(rel >= 10 ? 0 : 2)}×`);
