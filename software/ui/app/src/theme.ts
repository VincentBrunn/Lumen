// Chakra UI v3 system for the app: one palette family, light and dark (docs/app/design.md).
// Screen code uses semantic tokens only (canvas, surface, ink…). Canvas-drawn things (uPlot, the map,
// the 3D scene) read the same values through usePalette().
import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";
import { useTheme } from "next-themes";
import type { ColormapId } from "@pm/core";

export type Palette = {
  canvas: string;
  rail: string;
  surface: string;
  raised: string;
  raisedHi: string;
  ink: string;
  strong: string;
  inkMuted: string;
  accent: string;
  line: string;
  edge: string;
  scrim: string;
  /** Unscanned wall on the map and the tube. */
  unscanned: string;
  grid: string;
  cellBorder: string;
  chartGrid: string;
  chartTick: string;
  pastCurve: string;
  /** Probe colours in the 3D scene. */
  shaft: string;
  tip: string;
  /** Inverse of ink, for text on a solid ink block (selected segment). */
  onInk: string;
};

export const PALETTE: Record<"dark" | "light", Palette> = {
  dark: {
    canvas: "#0E1020",
    rail: "#14172B",
    surface: "#1A1E36",
    raised: "#262B4A",
    raisedHi: "#2C3260",
    ink: "#EEF0FA",
    strong: "#FFFFFF",
    inkMuted: "#CDD2EE",
    accent: "#FFF4D6",
    line: "#3A4070",
    edge: "#6B73B0",
    scrim: "rgba(14,16,32,0.72)",
    unscanned: "#262B4A",
    grid: "rgba(205,210,238,0.16)",
    cellBorder: "rgba(205,210,238,0.30)",
    chartGrid: "rgba(205,210,238,0.12)",
    chartTick: "rgba(205,210,238,0.30)",
    pastCurve: "rgba(205,210,238,0.38)",
    shaft: "#8F96BF",
    tip: "#FFF4D6",
    onInk: "#0E1020",
  },
  light: {
    canvas: "#E9ECF4",
    rail: "#F3F4F9",
    surface: "#FFFFFF",
    raised: "#EEF0F6",
    raisedHi: "#E1E4F0",
    ink: "#14172B",
    strong: "#0E1020",
    inkMuted: "#4A5070",
    accent: "#3A43B0",
    line: "#DDE0EC",
    edge: "#7A80A8",
    scrim: "rgba(243,244,249,0.80)",
    unscanned: "#BCC1D4",
    grid: "rgba(20,23,43,0.10)",
    cellBorder: "rgba(255,255,255,0.70)",
    chartGrid: "rgba(20,23,43,0.09)",
    chartTick: "rgba(20,23,43,0.30)",
    pastCurve: "rgba(74,80,112,0.40)",
    shaft: "#C9CDE2",
    tip: "#3A43B0",
    onInk: "#FFFFFF",
  },
};

/** IEC 60601-1-8 status fills: identical in both themes, always a filled chip with icon and word. */
export const STATUS = { fault: "#B3261E", caution: "#F5C518", notice: "#3FD0E0" } as const;

/** Default colour map per theme: berlin (dark centre) on dark, vik (light centre) on light. */
export const AUTO_COLORMAP: Record<"dark" | "light", ColormapId> = { dark: "berlin", light: "vik" };

export const FONT = "'Mona Sans Variable', system-ui, sans-serif";
export const EASE = "cubic-bezier(0.2, 0, 0, 1)";

export function useMode(): "dark" | "light" {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "light" ? "light" : "dark";
}
export function usePalette(): Palette {
  return PALETTE[useMode()];
}

const D = PALETTE.dark;
const Lt = PALETTE.light;
const pair = (k: keyof Palette) => ({ value: { base: Lt[k], _dark: D[k] } });
const v = (value: string) => ({ value });

const config = defineConfig({
  globalCss: {
    html: { colorPalette: "gray", overflow: "hidden" },
    body: { bg: "canvas", color: "ink", fontFamily: FONT, overflow: "hidden" },
    "*:focus-visible": { outline: "2px solid {colors.accent} !important", outlineOffset: "2px" },
  },
  theme: {
    tokens: {
      colors: {
        fault: v(STATUS.fault),
        caution: v(STATUS.caution),
        notice: v(STATUS.notice),
      },
      fonts: { body: v(FONT), heading: v(FONT), mono: v(FONT) },
      radii: { card: v("16px"), hud: v("16px"), ctl: v("10px") },
      easings: { app: v(EASE) },
      durations: { quick: v("120ms"), mid: v("180ms"), slow: v("240ms") },
    },
    semanticTokens: {
      colors: {
        canvas: pair("canvas"),
        rail: pair("rail"),
        surface: pair("surface"),
        raised: pair("raised"),
        raisedHi: pair("raisedHi"),
        ink: pair("ink"),
        strong: pair("strong"),
        inkMuted: pair("inkMuted"),
        accent: pair("accent"),
        line: pair("line"),
        edge: pair("edge"),
        scrim: pair("scrim"),
        onInk: pair("onInk"),
        bg: {
          DEFAULT: pair("canvas"),
          subtle: pair("surface"),
          muted: pair("raised"),
          emphasized: pair("raisedHi"),
          panel: pair("surface"),
          inverted: pair("ink"),
        },
        fg: { DEFAULT: pair("ink"), muted: pair("inkMuted"), subtle: pair("inkMuted"), inverted: pair("canvas") },
        border: { DEFAULT: pair("edge"), muted: pair("line"), subtle: pair("line"), emphasized: pair("inkMuted") },
        gray: {
          contrast: pair("onInk"),
          fg: pair("ink"),
          subtle: pair("raised"),
          muted: pair("raisedHi"),
          emphasized: { value: { base: "#D3D7E7", _dark: "#3A4278" } },
          solid: pair("ink"),
          focusRing: pair("accent"),
          border: pair("edge"),
        },
        red: { contrast: v("#FFFFFF"), solid: v(STATUS.fault), fg: v("#FFFFFF"), subtle: v(STATUS.fault), muted: v(STATUS.fault), emphasized: v("#8E1D17"), focusRing: pair("accent"), border: v(STATUS.fault) },
        yellow: { contrast: v("#000000"), solid: v(STATUS.caution), fg: v("#000000"), subtle: v(STATUS.caution), muted: v(STATUS.caution), emphasized: v("#D9AE10"), focusRing: pair("accent"), border: v(STATUS.caution) },
        cyan: { contrast: v("#000000"), solid: v(STATUS.notice), fg: v("#000000"), subtle: v(STATUS.notice), muted: v(STATUS.notice), emphasized: v("#2FB8C8"), focusRing: pair("accent"), border: v(STATUS.notice) },
      },
      shadows: {
        card: { value: { base: "0 1px 2px rgba(20,23,43,.06), 0 4px 14px rgba(20,23,43,.07)", _dark: "none" } },
        float: { value: { base: "0 8px 28px rgba(20,23,43,.16)", _dark: "0 8px 28px rgba(0,0,0,.45)" } },
      },
    },
  },
});

export const system = createSystem(defaultConfig, config);

