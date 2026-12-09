// Chakra UI v3 system for the bench tester. Same palette family as the app (docs/app/design.md) so the two
// read as one product, but plainer: no 3D scene, no glow. Screen code uses semantic tokens only.
import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";

export const PALETTE = {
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
    onInk: "#FFFFFF",
  },
} as const;
type Key = keyof (typeof PALETTE)["dark"];

/**
 * Status fills, identical in both themes. Always a filled chip with an icon and a word, never colour alone.
 * Text contrast on each fill: ok 5.3:1 (white), fault 6.5:1 (white), caution 12.9:1 (black), notice 11.3:1 (black).
 */
export const STATUS = { ok: "#1F7A45", fault: "#B3261E", caution: "#F5C518", notice: "#3FD0E0" } as const;

export const FONT = "'Mona Sans Variable', system-ui, sans-serif";
export const EASE = "cubic-bezier(0.2, 0, 0, 1)";

const pair = (k: Key) => ({ value: { base: PALETTE.light[k], _dark: PALETTE.dark[k] } });
const v = (value: string) => ({ value });

const config = defineConfig({
  globalCss: {
    html: { colorPalette: "gray" },
    body: { bg: "canvas", color: "ink", fontFamily: FONT },
    "*:focus-visible": { outline: "2px solid {colors.accent} !important", outlineOffset: "2px" },
  },
  theme: {
    tokens: {
      colors: {
        ok: v(STATUS.ok),
        fault: v(STATUS.fault),
        caution: v(STATUS.caution),
        notice: v(STATUS.notice),
      },
      fonts: { body: v(FONT), heading: v(FONT), mono: v(FONT) },
      radii: { card: v("14px"), ctl: v("10px") },
      easings: { app: v(EASE) },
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
      },
      shadows: {
        card: { value: { base: "0 1px 2px rgba(20,23,43,.06), 0 4px 14px rgba(20,23,43,.07)", _dark: "none" } },
        float: { value: { base: "0 8px 28px rgba(20,23,43,.16)", _dark: "0 8px 28px rgba(0,0,0,.45)" } },
      },
    },
  },
});

export const system = createSystem(defaultConfig, config);
