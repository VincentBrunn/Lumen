// B1 (task 02b): ScanController against the simulator: pause / resume / stop from every state.
// Runs on real timers at a high playback speed so the loop parks on timer waits, as it does when
// a person clicks Pause or Stop in the app.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, DEFAULT_LIMITS, DEFAULT_PHANTOM, DEFAULT_THRESHOLDS, DEMO_REGION, ScanController, SimulatorSource, simulateRun } from "../src/index";
import type { Limits, PhantomConfig, PressRaw, ScanConfig } from "../src/types";
import { sleep, until } from "./helpers";

/** Counts press() calls so "no press after stop" can be checked at the source. */
class SpySource extends SimulatorSource {
  pressCalls = 0;
  async press(limits: Limits): Promise<PressRaw> {
    this.pressCalls++;
    return super.press(limits);
  }
}

const cfg = (mode: ScanConfig["mode"] = "adaptive"): ScanConfig => ({
  mode,
  region: DEMO_REGION,
  grid: DEFAULT_GRID,
  limits: DEFAULT_LIMITS,
  thresholds: DEFAULT_THRESHOLDS,
  groundTruth: DEFAULT_PHANTOM.contents,
});

async function setup(speed = 1000, phantom: PhantomConfig = DEFAULT_PHANTOM) {
  const src = new SpySource({ phantom, speed });
  src.connectDelayMs = 0;
  await src.connect();
  await src.home();
  return { src, ctl: new ScanController(src) };
}

const allHomed = (src: SimulatorSource) => Object.values(src.statusStore.getState().homed).every(Boolean);
const noneHomed = (src: SimulatorSource) => Object.values(src.statusStore.getState().homed).every((h) => !h);
/** Pressing data that must not depend on how the run was driven. */
const sig = (ps: { x: number; theta: number; pass: string; stiffness: number; cls?: string }[]) => ps.map((p) => `${p.x}|${p.theta}|${p.pass}|${p.stiffness}|${p.cls}`);
const reference = (mode: ScanConfig["mode"]) => simulateRun(cfg(mode), { startedAt: "ref" });

describe("ScanController: an uninterrupted run", () => {
  it.each(["adaptive", "raster"] as const)("%s: presses the same points with the same readings as simulateRun (same data interface)", async (mode) => {
    const { src, ctl } = await setup(Infinity);
    await ctl.start(cfg(mode), { phantom: DEFAULT_PHANTOM });
    const ref = reference(mode);
    expect(ctl.state.phase).toBe("complete");
    expect(sig(ctl.state.presses)).toEqual(sig(ref.presses));
    expect(ctl.state.run!.findings).toEqual(ref.findings);
    expect(ctl.state.run!.duration_s).toBe(ref.duration_s);
    expect(src.pressCalls).toBe(ref.presses.length);
    expect(allHomed(src)).toBe(true);
  });
});

describe("ScanController: pause and resume", () => {
  it("pausing and resuming at any point leaves the run's data unchanged (coarse and refining)", async () => {
    const ref = reference("adaptive");
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: ref.presses.length - 2 }), async (n) => {
        const { ctl } = await setup();
        const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
        await until(() => ctl.state.presses.length >= n, 5000, `${n} presses`);
        const phaseBefore = ctl.state.phase;
        ctl.pause();
        expect(ctl.state.phase).toBe("paused");
        expect(ctl.state.resumePhase).toBe(phaseBefore);
        const atPause = ctl.state.presses.length;
        await sleep(25);
        const settled = ctl.state.presses.length;
        // The press in flight may finish; nothing after it starts.
        expect(settled - atPause).toBeLessThanOrEqual(1);
        await sleep(25);
        expect(ctl.state.presses.length).toBe(settled);
        expect(ctl.state.phase).toBe("paused");
        ctl.resume();
        expect(["coarse", "refining"]).toContain(ctl.state.phase);
        await done;
        expect(ctl.state.phase).toBe("complete");
        expect(sig(ctl.state.presses)).toEqual(sig(ref.presses));
      }),
      { numRuns: 8 },
    );
  }, 60_000); // real timers, ~1.4 s alone: explicit timeout so machine load can't trip vitest's 5 s default

  it("pause while refining resumes into refining", async () => {
    const { ctl } = await setup();
    const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.phase === "refining" && ctl.state.presses.length >= 55);
    ctl.pause();
    expect(ctl.state.resumePhase).toBe("refining");
    await sleep(10);
    ctl.resume();
    expect(ctl.state.phase).toBe("refining");
    await done;
    expect(ctl.state.phase).toBe("complete");
  });

  it("pause twice is one pause; resume when not paused does nothing", async () => {
    const { ctl } = await setup();
    const done = ctl.start(cfg("raster"), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= 5);
    ctl.resume(); // not paused: no-op
    expect(ctl.state.phase).toBe("raster");
    ctl.pause();
    ctl.pause();
    expect(ctl.state.resumePhase).toBe("raster");
    ctl.resume();
    await done;
    expect(ctl.state.phase).toBe("complete");
  });

  it("pause and resume are no-ops in idle, complete, stopped and error", async () => {
    // Each call is checked on its own. Checking only after pause() then resume() would pass even
    // if pause() wrongly paused a finished run, because resume() would put the old phase back.
    const noOps = (ctl: Awaited<ReturnType<typeof setup>>["ctl"], phase: string) => {
      for (const f of [() => ctl.pause(), () => ctl.resume(), () => ctl.pause()]) {
        f();
        expect(ctl.state.phase).toBe(phase);
        expect(ctl.state.resumePhase).toBeNull();
      }
    };
    const a = await setup(Infinity);
    expect(a.ctl.state.resumePhase).toBeNull();
    noOps(a.ctl, "idle");
    await a.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    expect(a.ctl.state.phase).toBe("complete");
    noOps(a.ctl, "complete");

    const b = await setup();
    const done = b.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => b.ctl.state.presses.length >= 3);
    await b.ctl.stop();
    await done;
    expect(b.ctl.state.phase).toBe("stopped");
    noOps(b.ctl, "stopped");

    const c = await setup();
    const doneC = c.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => c.ctl.state.presses.length >= 3);
    c.src.injectFault("axis-fault");
    await doneC;
    expect(c.ctl.state.phase).toBe("error");
    expect(c.ctl.state.error?.code).toBe("AXIS_FAULT");
    noOps(c.ctl, "error");
  });
});

describe("ScanController: stop", () => {
  it.each([
    ["coarse", "adaptive", 5],
    ["refining", "adaptive", 60],
    ["raster", "raster", 20],
  ] as const)("from %s: ends stopped, clears homed, and no press follows", async (phase, mode, n) => {
    const { src, ctl } = await setup();
    const done = ctl.start(cfg(mode), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= n);
    expect(ctl.state.phase).toBe(phase);
    await ctl.stop();
    const calls = src.pressCalls;
    await done;
    await sleep(30);
    expect(ctl.state.phase).toBe("stopped");
    expect(ctl.state.run?.outcome).toBe("stopped");
    expect(noneHomed(src)).toBe(true);
    expect(src.pressCalls).toBe(calls);
    expect(ctl.state.run!.presses.length).toBeLessThanOrEqual(calls);
    expect(ctl.state.run!.presses.length).toBeLessThan(reference(mode).presses.length);
    expect(ctl.state.run!.phantom).toEqual(DEFAULT_PHANTOM);
  });

  it("from paused: ends stopped at once, clears homed, and no press follows", async () => {
    const { src, ctl } = await setup();
    const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= 10);
    ctl.pause();
    await sleep(20);
    const n = ctl.state.presses.length;
    const calls = src.pressCalls;
    await ctl.stop();
    expect(ctl.state.phase).toBe("stopped");
    await done;
    await sleep(30);
    expect(src.pressCalls).toBe(calls);
    expect(ctl.state.run!.presses.length).toBe(n);
    expect(ctl.state.run!.outcome).toBe("stopped");
    expect(noneHomed(src)).toBe(true);
    // Resume after stop does not restart anything.
    ctl.resume();
    await sleep(10);
    expect(ctl.state.phase).toBe("stopped");
    expect(src.pressCalls).toBe(calls);
  });

  it("from idle, complete, stopped and error: phase unchanged, homed cleared (drivers off)", async () => {
    const a = await setup(Infinity);
    await a.ctl.stop();
    expect(a.ctl.state.phase).toBe("idle");
    expect(noneHomed(a.src)).toBe(true);

    const b = await setup(Infinity);
    await b.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    const runB = b.ctl.state.run;
    await b.ctl.stop();
    expect(b.ctl.state.phase).toBe("complete");
    expect(b.ctl.state.run).toBe(runB);
    expect(noneHomed(b.src)).toBe(true);

    const c = await setup();
    const doneC = c.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => c.ctl.state.presses.length >= 3);
    await c.ctl.stop();
    await doneC;
    const runC = c.ctl.state.run;
    await c.ctl.stop();
    expect(c.ctl.state.phase).toBe("stopped");
    expect(c.ctl.state.run).toBe(runC);

    const d = await setup();
    const doneD = d.ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => d.ctl.state.presses.length >= 3);
    d.src.injectFault("axis-fault");
    await doneD;
    await d.ctl.stop();
    expect(d.ctl.state.phase).toBe("error");
    expect(noneHomed(d.src)).toBe(true);
  });

  it("a new scan after stop needs rehoming (the simulator refuses to move)", async () => {
    const { src, ctl } = await setup();
    const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= 3);
    await ctl.stop();
    await done;
    const calls = src.pressCalls;
    await ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    expect(ctl.state.phase).toBe("error");
    expect(ctl.state.error?.code).toBe("NOT_HOMED");
    expect(src.pressCalls).toBe(calls);
  });

  // FINDING F7 (docs/study/core-findings.md): stop() from paused builds the run without the
  // phantom, while stop() during a press keeps it, so a run stopped from pause can't be replayed honestly.
  //
  // Review round 2: the timer-driven setup is shared by a plain test that pins its preconditions
  // and by the it.fails, which holds the one bug assertion. An it.fails passes on any throw, so
  // with the setup only inside it a timeout or a missing run would have looked like the bug.
  async function stoppedFromPause() {
    const { ctl } = await setup();
    const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= 5);
    ctl.pause();
    await sleep(10);
    const phaseBeforeStop = ctl.state.phase;
    await ctl.stop();
    await done;
    return { ctl, phaseBeforeStop };
  }
  it("F7 preconditions: a scan stopped from paused ends as a stopped run with its presses", async () => {
    const { ctl, phaseBeforeStop } = await stoppedFromPause();
    expect(phaseBeforeStop).toBe("paused");
    expect(ctl.state.phase).toBe("stopped");
    expect(ctl.state.run).not.toBeNull();
    expect(ctl.state.run!.outcome).toBe("stopped");
    expect(ctl.state.run!.presses.length).toBeGreaterThanOrEqual(5);
  });
  it.fails("F7: stopped from paused, the run keeps its phantom like a run stopped while pressing", async () => {
    const { ctl } = await stoppedFromPause();
    expect(ctl.state.run!.phantom).toEqual(DEFAULT_PHANTOM);
  });
});

describe("ScanController: reset during a run", () => {
  // FINDING F4 (docs/study/core-findings.md): reset() (also called by start() and replay()) only
  // bumps the controller's token. The old loop's in-flight moveTo is not cancelled, and there is
  // no token check between moveTo, tare and press, so the abandoned run tares and presses once
  // more after the reset. Reachable from the app by pressing Replay on Results/Trials mid-scan.
  //
  // Review round 2: setup and preconditions are in a plain test; the it.fails holds only the bug
  // assertion (an it.fails passes on any throw, including a timeout in its setup).
  async function resetWhileMoving() {
    const { src, ctl } = await setup();
    const done = ctl.start(cfg(), { phantom: DEFAULT_PHANTOM });
    await until(() => ctl.state.presses.length >= 5);
    let callsAtReset = -1;
    let stateAtReset = "";
    await new Promise<void>((resolve) => {
      const unsub = src.statusStore.subscribe((s) => {
        if (s.state === "moving" && callsAtReset < 0) {
          stateAtReset = s.state;
          ctl.reset();
          callsAtReset = src.pressCalls;
          unsub();
          resolve();
        }
      });
    });
    await done;
    await sleep(30);
    return { src, ctl, callsAtReset, stateAtReset };
  }
  it("F4 preconditions: reset() lands while the probe is moving, mid-scan, and leaves the controller idle", async () => {
    const { ctl, callsAtReset, stateAtReset } = await resetWhileMoving();
    expect(stateAtReset).toBe("moving");
    expect(callsAtReset).toBeGreaterThanOrEqual(5);
    expect(ctl.state.phase).toBe("idle");
    expect(ctl.state.presses).toEqual([]);
  });
  it.fails("F4: after reset() while the probe is moving, the abandoned run issues no further press", async () => {
    const { src, callsAtReset } = await resetWhileMoving();
    expect(src.pressCalls).toBe(callsAtReset);
  });
});
