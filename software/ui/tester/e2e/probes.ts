// How a person tests each part, and what they would conclude from what they saw and felt. Each probe drives the
// card's own buttons (or the simulated hands), watches the simulated bench, and returns "as-labelled",
// "other-way" or "nothing". The tests then pick the matching verdict, as the person would.
import { expect, type Bench, type Part } from "./bench";

export type Seen = "as-labelled" | "other-way" | "nothing";
export interface Probe {
  seen: Seen;
  /** What was seen, for the test log and failure messages. */
  detail: string;
  /** Motor feel noticed during the move (for the Diagnose observation). */
  feels?: string[];
}

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const classify = (d: number, want: number): Seen => (d > want * 0.8 ? "as-labelled" : d < -want * 0.8 ? "other-way" : Math.abs(d) < want * 0.1 ? "nothing" : (`odd:${d}` as Seen));

async function homeProbe(b: Bench, id: "advHome" | "rotHome"): Promise<Probe> {
  const state = async () => {
    await b.settle();
    return (await b.page.getByTestId(`${id}-state`).getAttribute("data-active")) === "true";
  };
  const rest = await state();
  await b.click(`sim-hold-${id}`);
  const held = await state();
  await b.click(`sim-hold-${id}`);
  const after = await state();
  const detail = `at rest ${rest ? "active" : "rest"}, held ${held ? "active" : "rest"}, let go ${after ? "active" : "rest"}`;
  if (!rest && held && !after) return { seen: "as-labelled", detail };
  if (rest && !held && after) return { seen: "other-way", detail };
  if (rest === held && held === after) return { seen: "nothing", detail };
  return { seen: `odd` as Seen, detail };
}

export const PROBES: Record<Part, (b: Bench) => Promise<Probe>> = {
  // Card 1: Identify, and watch the RGB LED.
  board: async (b) => {
    const w = await b.watch("board", () => b.click("board-identify"));
    const lit = w.samples.some((s) => s.led);
    return { seen: lit ? "as-labelled" : "nothing", detail: `LED ${lit ? "blinked" : "never lit"}; "${w.text}"` };
  },

  // Card 3: Energise, feel the shafts; Release, feel again.
  enable: async (b) => {
    const on = await b.watch("enable", () => b.click("enable-on"));
    const off = await b.watch("enable", () => b.click("enable-off"));
    const lockOn = on.after.driversLive;
    const lockOff = off.after.driversLive;
    const detail = `energised: shafts ${lockOn ? "locked" : "free"}; released: shafts ${lockOff ? "locked" : "free"}`;
    if (lockOn && !lockOff) return { seen: "as-labelled", detail };
    if (!lockOn && lockOff) {
      // leave the drivers off for the next step
      await b.click("enable-on");
      await b.result("enable");
      return { seen: "other-way", detail };
    }
    return { seen: lockOn ? ("odd" as Seen) : "nothing", detail };
  },

  // Card 4: 5 mm toward the phantom, watch the carriage.
  adv: async (b) => {
    await b.stepSize("adv", "5 mm");
    const w = await b.watch("adv", () => b.click("adv-toward"));
    const d = w.after.adv.mm - w.before.adv.mm;
    const feels = [...new Set(w.samples.map((s) => s.adv.feel))];
    return { seen: classify(d, 5), detail: `carriage moved ${d.toFixed(2)} mm (+ = toward the phantom), felt ${feels.join("/")}; "${w.text}"`, feels };
  },

  // Card 5: 15° θ+, watch the top of the shaft.
  rot: async (b) => {
    await b.stepSize("rot", "15°");
    const w = await b.watch("rot", () => b.click("rot-plus"));
    const d = wrap180(w.after.rot.deg - w.before.rot.deg);
    const feels = [...new Set(w.samples.map((s) => s.rot.feel))];
    return { seen: classify(d, 15), detail: `shaft turned ${d.toFixed(2)}° (+ = θ+), felt ${feels.join("/")}; "${w.text}"`, feels };
  },

  // Card 6: attach, then 5° tip out, watch the tip.
  servo: async (b) => {
    await b.attachServo();
    await b.stepSize("servo", "5°");
    const w = await b.watch("servo", () => b.click("servo-out"));
    await b.page.waitForTimeout(300); // the horn follows the pulse at servo speed
    const after = await b.phys();
    const d = after.servo.hornDeg - w.before.servo.hornDeg;
    return { seen: classify(d, 5), detail: `horn moved ${d.toFixed(1)}° (+ = tip out), pulses ${after.servo.pulses ? "on" : "off"}; "${w.text}"` };
  },

  // Cards 7 and 8: hold the lever (the vane in the slot), let go, watch the state on the card.
  advHome: (b) => homeProbe(b, "advHome"),
  rotHome: (b) => homeProbe(b, "rotHome"),

  // Card 9: Tare, push the tip about 1 N, read the page's suggestion.
  force: async (b) => {
    await b.click("force-tare");
    const tare = await b.result("force");
    await b.click("sim-push-force");
    await b.page.waitForTimeout(700);
    const hint = (await b.page.getByTestId("suggest-force").count()) ? await b.page.getByTestId("suggest-force").innerText() : "";
    await b.click("sim-push-force");
    await b.page.waitForTimeout(300);
    const detail = `tare: "${tare}"; while pushing the page says: "${hint || "(nothing)"}"`;
    // a 1 N push is about 20000 counts on the simulated bar: a figure in the millions is a stale rail, not a push
    const by = Number(/(?:rose|fell) by up to (\d+)/.exec(hint)?.[1] ?? 0);
    if (by > 200_000) return { seen: "odd" as Seen, detail };
    if (/rose by/.test(hint)) return { seen: "as-labelled", detail };
    if (/fell by/.test(hint)) return { seen: "other-way", detail };
    return { seen: "nothing", detail };
  },

  // Card 10: attach the servo, mark the angle, tip out 5°, read the page's suggestion.
  depth: async (b) => {
    await b.attachServo();
    await b.settle();
    if (await b.page.getByTestId("depth-mark").isEnabled()) await b.click("depth-mark");
    await b.click("depth-out");
    const r = await b.result("depth");
    await b.page.waitForTimeout(500);
    await b.settle();
    const hint = (await b.page.getByTestId("suggest-depth").count()) ? await b.page.getByTestId("suggest-depth").innerText() : "";
    const detail = `"${r}"; the page says: "${hint || "(nothing)"}"`;
    if (/angle rose/.test(hint)) return { seen: "as-labelled", detail };
    if (/angle fell/.test(hint)) return { seen: "other-way", detail };
    return { seen: "nothing", detail };
  },
};

/** Probe a part and check what the person would see. */
export async function expectSeen(b: Bench, part: Part, want: Seen): Promise<Probe> {
  const p = await PROBES[part](b);
  expect(p.seen, `${part}: ${p.detail}`).toBe(want);
  return p;
}
