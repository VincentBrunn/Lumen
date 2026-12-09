// Page-only state that several places open: the Settings dialog (the rotation words), the Flash firmware dialog,
// and which pin the debug panel should point at. Not persisted.
import { create } from "zustand";

interface Ui {
  settingsOpen: boolean;
  flashOpen: boolean;
  /** A GPIO a Diagnose step asked to look at; the debug panel marks that row. */
  pinFocus: number | null;
  setSettingsOpen: (o: boolean) => void;
  setFlashOpen: (o: boolean) => void;
  setPinFocus: (g: number | null) => void;
}

export const useUi = create<Ui>((set) => ({
  settingsOpen: false,
  flashOpen: false,
  pinFocus: null,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setFlashOpen: (flashOpen) => set({ flashOpen }),
  setPinFocus: (pinFocus) => set({ pinFocus }),
}));

/** Scroll a page section into view and move keyboard focus to it. */
export function goTo(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.focus({ preventScroll: true });
  });
}
