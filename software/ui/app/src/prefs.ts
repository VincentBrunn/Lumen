// App-only preferences (persisted): rail open per screen, Presenter mode, colour-map choice, camera view.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ColormapId, ScreenId } from "@pm/core";
import { useApp } from "@pm/core/react";
import { AUTO_COLORMAP, useMode } from "./theme";

type Prefs = {
  railOpen: Partial<Record<ScreenId, boolean>>;
  presenter: boolean;
  colormap: "auto" | ColormapId;
  follow: "follow" | "outside";
  setRail: (s: ScreenId, open: boolean) => void;
  setPresenter: (v: boolean) => void;
  setColormap: (c: "auto" | ColormapId) => void;
  setFollow: (f: "follow" | "outside") => void;
};

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      railOpen: {},
      presenter: false,
      colormap: "auto",
      follow: "follow",
      setRail: (s, open) => set((p) => ({ railOpen: { ...p.railOpen, [s]: open } })),
      setPresenter: (presenter) => set({ presenter }),
      setColormap: (colormap) => set({ colormap }),
      setFollow: (follow) => set({ follow }),
    }),
    { name: "pm-app-prefs", partialize: (p) => ({ railOpen: p.railOpen, presenter: p.presenter, colormap: p.colormap, follow: p.follow }) },
  ),
);

/** The colour map in use: per theme when "auto" (berlin on dark, vik on light). */
export function useColormap(): ColormapId {
  const mode = useMode();
  const pick = usePrefs((p) => p.colormap);
  return pick === "auto" ? AUTO_COLORMAP[mode] : pick;
}

export function useRailOpen(screen: ScreenId): boolean {
  const open = usePrefs((p) => p.railOpen[screen]);
  const presenter = usePrefs((p) => p.presenter);
  if (screen === "live" && presenter) return false;
  return open ?? true;
}

export const useReduceMotion = () => useApp((s) => s.settings.reduceMotion);
