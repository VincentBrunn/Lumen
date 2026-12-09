// Background events → toasts (app-feel rule 11: toasts are for things the operator didn't just click).
import { useEffect } from "react";
import { fmt } from "@pm/core";
import { useApp } from "@pm/core/react";
import { notify } from "./ui/chrome";

export function useEvents() {
  useEffect(() => {
    // Demo states jump straight into a state; don't toast those transitions.
    const quiet = () => !!(window as unknown as { __pmQuiet?: boolean }).__pmQuiet || navigator.webdriver;
    return useApp.subscribe((s, p) => {
      if (quiet()) return;
      if (s.status.link === "connected" && p.status.link !== "connected") notify("Connected", { description: s.sourceKind === "simulator" ? "Simulator ready" : (s.status.port ?? "USB device") });
      if (s.status.link === "error" && p.status.link !== "error") notify("USB link lost", { tone: "error", description: "Reconnect on the Device screen." });
      const homed = (h: typeof s.status.homed) => h.adv && h.rot && h.press;
      if (homed(s.status.homed) && !homed(p.status.homed)) notify("All axes homed");
      if (p.busy === "tare" && s.busy === null && !s.lastError) notify("Load cell tared");
      const ph = s.scan.phase;
      if (ph !== p.scan.phase) {
        if (ph === "complete") notify("Scan complete", { description: `${fmt.int(s.scan.presses.length)} presses, ${s.scan.findings.length} suspected inclusions` });
        if (ph === "stopped") notify("Scan stopped early", { tone: "warning", description: "The partial map is kept. Rehome before the next scan." });
        if (ph === "error") notify("Scan halted by a fault", { tone: "error", description: s.scan.error?.msg });
        if (ph === "refining" && p.scan.phase === "coarse") notify("Coarse pass done, refining", { tone: "info", description: `${fmt.int(s.scan.planned)} presses planned in total` });
      }
    });
  }, []);
}
