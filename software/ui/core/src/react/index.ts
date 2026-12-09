// React bindings for the core. Concepts import from "@pm/core/react".
import { useEffect, useMemo } from "react";
import { useHashLocation } from "wouter/use-hash-location";
import { useShallow } from "zustand/react/shallow";
import { useApp, selectMoving, selectResultRun, setConceptDefaults } from "./store";
import { SCREENS, type ScreenId } from "../copy";
import { unrollCells } from "../map";
import { curvePoints } from "../physics";

export * from "./store";
export * from "./demo";
export { useShallow };

/** Current screen from the URL hash (#/live), and a navigate function. */
export function useScreen(): [ScreenId, (s: ScreenId) => void] {
  const [loc, nav] = useHashLocation();
  const id = (loc.replace(/^\//, "") || "connect") as ScreenId;
  const valid = SCREENS.some((s) => s.id === id) ? id : "connect";
  return [valid, (s) => nav(`/${s}`)];
}

export const useMoving = () => useApp(selectMoving);
export const useResultRun = () => useApp(selectResultRun);

/** Live map cells for the current scan (memoised on the presses array). */
export function useLiveCells() {
  const presses = useApp((s) => s.scan.presses);
  const grid = useApp((s) => s.scan.config?.grid ?? s.settings.grid);
  return useMemo(() => unrollCells({ presses, grid }), [presses, grid]);
}

/** Current press curve plus the last few, as plot-ready points (depth past contact vs force). */
export function useLiveCurves() {
  const { live, recent } = useApp(useShallow((s) => ({ live: s.scan.live, recent: s.scan.recent })));
  return useMemo(() => {
    const ci = live.findIndex((s) => s.f > 0.05);
    const contact = ci > 0 ? live[ci - 1].d : (live.at(-1)?.d ?? 0);
    return {
      current: ci >= 0 ? curvePoints(live, contact) : [],
      recent: recent.map((r) => ({ id: r.id, cls: r.cls, points: curvePoints(r.samples, r.contactDepth) })),
    };
  }, [live, recent]);
}

/** Keyboard: Space pauses/resumes, Escape stops. */
export function useScanShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const s = useApp.getState();
      if (e.key === "Escape") void s.stopAll();
      if (e.key === " " && ["coarse", "refining", "raster", "paused"].includes(s.scan.phase)) {
        e.preventDefault();
        if (s.scan.phase === "paused") s.resume();
        else s.pause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Apply prefers-reduced-motion to the reduceMotion setting on first load. */
export function useReducedMotionDefault() {
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) useApp.getState().setSettings({ reduceMotion: true });
  }, []);
}
export { MapCanvas, type MapCanvasProps } from "./MapCanvas";

/**
 * Concept defaults (theme, colour map…) applied once per browser origin, before anything is persisted.
 * Call at module scope in main.tsx, before render.
 */
export function initConceptDefaults(settings: Partial<import("./store").Settings>) {
  setConceptDefaults(settings);
  let persisted = false;
  try {
    persisted = !!localStorage.getItem("pm.app.v1");
  } catch {
    /* storage blocked */
  }
  if (!persisted) useApp.setState((s) => ({ settings: { ...s.settings, ...settings } }));
}
