// Named demo states. Every concept exposes them on window.__pm so one Playwright script can
// put any concept into any screen + state and screenshot it.
import { useApp, getController, getSimulator, DEMO_REGION, FULL_REGION } from "./store";
import type { ScreenId } from "../copy";

type Step = () => Promise<void> | void;
const app = () => useApp.getState();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freshConnected(homed: boolean) {
  getController().reset();
  const s = app();
  s.setSourceKind("simulator");
  s.clearFault();
  await s.disconnect();
  getSimulator().speed = Infinity;
  await s.connect();
  if (homed) await s.home();
  getSimulator().speed = 1;
  useApp.setState({ testPress: null, lastError: null, selectedPressId: null, resultRunId: null });
}

async function scanTo(ff: number | "all", after?: (s: ReturnType<typeof app>) => Promise<void> | void, speed = 1) {
  await freshConnected(true);
  app().setSetup({ mode: "adaptive", preset: "demo", region: DEMO_REGION, name: "Demo sector", groundTruth: { ...app().settings.simContents } });
  app().setSettings({ playbackSpeed: speed });
  if (ff === "all") {
    await app().startScan({ fastForward: 1e9 });
  } else {
    void app().startScan({ fastForward: ff });
    // Wait until the fast-forward is done and the next real-time press has started streaming.
    for (let i = 0; i < 200 && app().scan.presses.length < ff; i++) await sleep(20);
    await sleep(900);
  }
  if (after) await after(app());
}

export const DEMO_STATES: Record<string, { screen: ScreenId; label: string; run: Step }> = {
  "connect-disconnected": {
    screen: "connect",
    label: "Disconnected",
    run: async () => {
      getController().reset();
      app().clearFault();
      await app().disconnect();
    },
  },
  "connect-connecting": {
    screen: "connect",
    label: "Connecting",
    run: async () => {
      getController().reset();
      app().clearFault();
      await app().disconnect();
      // Hold the handshake open long enough to be photographed, then restore the normal delay.
      getSimulator().connectDelayMs = 20000;
      void app().connect();
      await sleep(150);
      getSimulator().connectDelayMs = 700;
    },
  },
  "connect-unhomed": { screen: "connect", label: "Connected, not homed", run: () => freshConnected(false) },
  "connect-ready": {
    screen: "connect",
    label: "Homed and ready, after a test press",
    run: async () => {
      await freshConnected(true);
      getSimulator().speed = Infinity;
      await app().jog("adv", 40);
      await app().jog("rot", 90);
      await app().runTestPress();
      getSimulator().speed = 1;
    },
  },
  "connect-error-port": {
    screen: "connect",
    label: "Error: USB link lost",
    run: async () => {
      await freshConnected(true);
      app().injectFault("port-lost");
    },
  },
  "connect-error-axis": {
    screen: "connect",
    label: "Error: axis fault",
    run: async () => {
      await freshConnected(true);
      app().injectFault("axis-fault");
    },
  },
  "setup-demo": {
    screen: "setup",
    label: "Demo sector, adaptive",
    run: async () => {
      await freshConnected(true);
      app().setSetup({ mode: "adaptive", preset: "demo", region: DEMO_REGION, groundTruth: null, name: "" });
      app().setUi({ setupAdvanced: false });
    },
  },
  "setup-full-raster": {
    screen: "setup",
    label: "Full tube, raster, advanced open",
    run: async () => {
      await freshConnected(true);
      app().setSetup({ mode: "raster", preset: "full", region: FULL_REGION, groundTruth: null });
      app().setUi({ setupAdvanced: true });
    },
  },
  "setup-ground-truth": {
    screen: "setup",
    label: "Validation trial with ground truth",
    run: async () => {
      await freshConnected(true);
      app().setSetup({ mode: "adaptive", preset: "full", region: FULL_REGION, groundTruth: { 1: "hard", 2: "soft", 3: "normal", 4: "hard", 5: "empty" }, name: "Trial 14" });
      app().setUi({ setupAdvanced: false });
    },
  },
  "live-idle": {
    screen: "live",
    label: "No scan yet",
    run: async () => {
      await freshConnected(true);
    },
  },
  "live-coarse": { screen: "live", label: "Running coarse pass", run: () => scanTo(22) },
  "live-refining": { screen: "live", label: "Refining", run: () => scanTo(72) },
  "live-paused": {
    screen: "live",
    label: "Paused",
    run: () =>
      scanTo(60, async (s) => {
        s.pause();
        await sleep(1500);
      }),
  },
  "live-complete": { screen: "live", label: "Complete", run: () => scanTo("all") },
  "live-stopped": {
    screen: "live",
    label: "Stopped early",
    run: () =>
      scanTo(35, async (s) => {
        await s.stopScan();
        await sleep(200);
      }),
  },
  "live-error": {
    screen: "live",
    label: "Error mid-scan",
    run: () =>
      scanTo(80, async (s) => {
        s.injectFault("axis-fault");
        await sleep(300);
      }),
  },
  "live-replay": {
    screen: "live",
    label: "Replay of a full raster at 50×",
    run: async () => {
      await freshConnected(true);
      const r = app().runs.find((x) => x.mode === "raster" && x.outcome === "complete");
      if (r) {
        app().setPlaybackSpeed(50);
        app().replayRun(r.id);
        await sleep(6000);
      }
    },
  },
  "results-adaptive": {
    screen: "results",
    label: "Adaptive run results",
    run: async () => {
      await scanTo("all");
      app().setUi({ resultsTab: "map" });
    },
  },
  "results-cell": {
    screen: "results",
    label: "Cell selected with its curve",
    run: async () => {
      await scanTo("all");
      const p = app().scan.presses.find((x) => x.cls === "stiffer" && x.pass === "fine");
      app().selectPress(p?.id ?? null);
      app().setUi({ resultsTab: "map" });
    },
  },
  "results-compare": {
    screen: "results",
    label: "Adaptive vs raster",
    run: async () => {
      await freshConnected(true);
      const r = app().runs.find((x) => x.mode === "raster" && x.outcome === "complete");
      app().selectResultRun(r?.id ?? null);
      app().setUi({ resultsTab: "compare" });
    },
  },
  "trials-runs": {
    screen: "trials",
    label: "Saved runs",
    run: async () => {
      await freshConnected(true);
      app().setUi({ trialsTab: "runs" });
    },
  },
  "trials-detection": {
    screen: "trials",
    label: "Detection table",
    run: async () => {
      await freshConnected(true);
      app().setUi({ trialsTab: "detection" });
    },
  },
  "trials-calibration": {
    screen: "trials",
    label: "Calibration / repeatability",
    run: async () => {
      await freshConnected(true);
      getSimulator().speed = Infinity;
      await app().jog("adv", 30);
      await app().jog("rot", 90);
      await app().runCalibration(20);
      getSimulator().speed = 1;
      app().setUi({ trialsTab: "calibration" });
    },
  },
  "trials-steploss": {
    screen: "trials",
    label: "Step-loss log",
    run: async () => {
      await freshConnected(true);
      app().setUi({ trialsTab: "steploss" });
    },
  },
  "settings-default": {
    screen: "settings",
    label: "Settings",
    run: async () => {
      await freshConnected(false);
    },
  },
};

export async function applyDemoState(name: string) {
  const st = DEMO_STATES[name];
  if (!st) throw new Error(`Unknown demo state ${name}`);
  location.hash = `#/${st.screen}`;
  await st.run();
  location.hash = `#/${st.screen}`;
}

declare global {
  interface Window {
    __pm?: { states: string[]; setState: (n: string) => Promise<void>; app: typeof useApp };
  }
}

/** Call once at app start. */
export function installDemoDriver() {
  window.__pm = { states: Object.keys(DEMO_STATES), setState: applyDemoState, app: useApp };
}
