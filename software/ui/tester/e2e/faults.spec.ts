// One test per injected fault (all 28 in PART_FAULTS). Each test breaks the part with the Simulated bench panel,
// tests the card the way a person would, and checks that what they see leads to the right verdict, and then:
// - Reversed: the fix line (what it sets, Apply fix, the wiring alternative); Apply fix; the card waits for a
//   re-test with "as labelled" locked; the re-test now goes as labelled; OK. The part stays wired wrong: the
//   software flag is the fix.
// - No response: no fix line; the Diagnose panel opens with the cause that matches the fault first; then the
//   part is repaired on the simulated bench, re-tested as labelled, and the card turns OK.
// - A fault the card still passes (a slightly jittery encoder, a noisy load cell whose push still stands out):
//   as labelled, OK, with the page saying what is wrong where it can.
import { CARD_N, expect, test, type Bench, type Part } from "./bench";
import { expectSeen, type Seen } from "./probes";

interface FaultCase {
  part: Part;
  kind: string;
  /** What the person sees when testing the broken part. */
  seen: Seen;
  /** No response: the first cause in the Diagnose panel, and the observation picked for a motor-like card. */
  top?: string;
  obs?: string;
  /** Extra checks on the card while the fault is in, before the probe. */
  extra?: (b: Bench) => Promise<void>;
  /** Checks after the verdict (faults the card still passes). */
  after?: (b: Bench) => Promise<void>;
}

const FIX_KEY: Partial<Record<Part, string>> = {
  enable: "enable",
  adv: "advDir",
  rot: "rotDir",
  servo: "servo",
  advHome: "advHome",
  rotHome: "rotHome",
  force: "force",
  depth: "depth",
};

const partCode = (b: Bench, part: string) => b.page.evaluate((p) => (window as any).__pmTester.session.getState().partCodes[p] ?? null, part); // eslint-disable-line @typescript-eslint/no-explicit-any

const CASES: FaultCase[] = [
  { part: "board", kind: "dead", seen: "nothing", top: "led" },
  { part: "enable", kind: "reversed", seen: "other-way" },
  { part: "enable", kind: "dead", seen: "nothing", top: "vmot", obs: "neither" },
  { part: "adv", kind: "reversed", seen: "other-way" },
  { part: "adv", kind: "dead", seen: "nothing", top: "unplugged", obs: "free" },
  { part: "adv", kind: "splitCoil", seen: "nothing", top: "splitCoil", obs: "buzz" },
  { part: "rot", kind: "reversed", seen: "other-way" },
  { part: "rot", kind: "dead", seen: "nothing", top: "unplugged", obs: "free" },
  { part: "rot", kind: "splitCoil", seen: "nothing", top: "splitCoil", obs: "buzz" },
  { part: "servo", kind: "reversed", seen: "other-way" },
  { part: "servo", kind: "dead", seen: "nothing", top: "power", obs: "silent" },
  { part: "advHome", kind: "reversed", seen: "other-way" },
  { part: "advHome", kind: "dead", seen: "nothing", top: "shortLow" },
  { part: "advHome", kind: "stuck", seen: "nothing", top: "broken" },
  { part: "rotHome", kind: "reversed", seen: "other-way" },
  { part: "rotHome", kind: "dead", seen: "nothing", top: "unpowered" },
  { part: "rotHome", kind: "stuck", seen: "nothing", top: "doOpen" },
  { part: "force", kind: "reversed", seen: "other-way" },
  { part: "force", kind: "dead", seen: "nothing", top: "unloaded" },
  {
    // 3000 counts of noise against 20000 for a 1 N push: the push still shows, so the card still passes, but the
    // page must say it is noisy and must not take the noise for a push.
    part: "force",
    kind: "noisy",
    seen: "as-labelled",
    extra: async (b) => {
      await expect(b.page.getByTestId("suggest-force")).toContainText("Noisy", { timeout: 8_000 });
      const hint = await b.page.getByTestId("suggest-force").innerText();
      expect(hint, "nobody pushed yet").toContain("No push seen yet");
      expect(hint).not.toMatch(/rose by|fell by/);
      expect((await b.io()).force.noise, "noise readout (p-p counts)").toBeGreaterThanOrEqual(2000);
    },
    after: async (b) => {
      await expect(b.page.getByTestId("suggest-force")).toContainText("Noisy");
      await b.setFault("force", "");
      await expect(b.page.getByTestId("suggest-force")).not.toContainText("Noisy");
    },
  },
  {
    part: "force",
    kind: "notReady",
    seen: "nothing",
    top: "notReady",
    extra: async (b) => {
      await expect.poll(() => partCode(b, "force")).toBe("hx711_not_ready");
      await expect(b.card("force")).toContainText("No samples");
    },
  },
  {
    part: "force",
    kind: "railed",
    seen: "nothing",
    top: "railed",
    extra: async (b) => {
      await expect(b.card("force")).toContainText("At full scale");
      // the suggestion says why no push can show, not "No push seen yet"
      await expect(b.page.getByTestId("suggest-force")).toContainText("stuck at full scale");
    },
  },
  { part: "depth", kind: "reversed", seen: "other-way" },
  { part: "depth", kind: "dead", seen: "nothing", top: "slips" },
  { part: "depth", kind: "noisy", seen: "as-labelled" },
  {
    part: "depth",
    kind: "missing",
    seen: "nothing",
    top: "missing",
    extra: async (b) => {
      await expect.poll(() => partCode(b, "depth")).toBe("as5600_missing");
      await expect(b.page.getByTestId("depth-found")).toHaveAttribute("data-active", "false");
      // no magnet verdict from a chip that does not answer
      await expect(b.page.getByTestId("depth-mag")).toHaveText("–");
      await expect(b.card("depth")).toContainText("Unknown: the AS5600 is not answering");
      await expect(b.card("depth")).not.toContainText("gain 0 of 128");
    },
  },
  {
    part: "depth",
    kind: "busStuck",
    seen: "nothing",
    top: "busStuck",
    extra: async (b) => {
      await expect.poll(() => partCode(b, "depth")).toBe("i2c_bus");
    },
  },
  {
    part: "depth",
    kind: "noMagnet",
    seen: "nothing",
    top: "magnet",
    extra: async (b) => {
      await expect(b.page.getByTestId("depth-mag")).toContainText("Not detected");
    },
  },
];

const VERDICT_FOR: Record<Seen, "ok" | "reversed" | "dead"> = { "as-labelled": "ok", "other-way": "reversed", nothing: "dead" };

test("the fault table covers every fault the simulated board can inject", async ({ bench }) => {
  // The Simulated bench panel offers exactly PART_FAULTS; every kind it offers must have a test here.
  await bench.click("sim-bench-toggle");
  const offered: string[] = [];
  for (const part of ["board", "enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth"]) {
    const kinds = await bench.page.getByTestId(`fault-${part}`).locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    for (const k of kinds) offered.push(`${part}/${k}`);
  }
  expect(offered.sort()).toEqual(CASES.map((c) => `${c.part}/${c.kind}`).sort());
});

for (const c of CASES) {
  test(`fault ${c.part}/${c.kind}: ${VERDICT_FOR[c.seen]}${c.top ? `, Diagnose → ${c.top}` : ""}`, async ({ bench: b }) => {
    const id = c.part;
    const verdict = VERDICT_FOR[c.seen];
    await b.setFault(c.part, c.kind);
    if (c.extra) await c.extra(b);
    const p = await expectSeen(b, c.part, c.seen);
    test.info().annotations.push({ type: "seen", description: p.detail });

    await b.click(`verdict-${id}-${verdict}`);
    await b.expectStatus(id, verdict);
    const fix = b.page.getByTestId(`fix-${id}`);
    const diag = b.page.getByTestId(`diagnose-${id}`);
    const shot = `fault-${String(CARD_N[id]).padStart(2, "0")}-${id}-${c.kind}.png`;

    if (verdict === "reversed") {
      // the fix line: what it sets, the button, and the wiring alternative
      await expect(fix).toBeVisible();
      await expect(fix).toContainText("Fix in software");
      await expect(fix).toContainText(`invert.${FIX_KEY[id]}`);
      await expect(b.page.getByTestId(`apply-fix-${id}`)).toBeEnabled();
      await expect(diag).toHaveCount(0);
      await b.shot(b.card(id), shot);

      await b.click(`apply-fix-${id}`);
      await expect(b.page.getByTestId(`retest-${id}`)).toBeVisible();
      await b.expectStatus(id, "retest");
      await expect(b.page.getByTestId(`verdict-${id}-ok`)).toBeDisabled();
      await expect.poll(async () => (await b.cfg())?.invert[FIX_KEY[id]!]).toBe(true);

      // re-test with the part still wired wrong: the flag makes it go as labelled
      await expectSeen(b, c.part, "as-labelled");
      await expect(b.page.getByTestId(`verdict-${id}-ok`)).toBeEnabled();
      await b.click(`verdict-${id}-ok`);
      await b.expectStatus(id, "ok");
      expect((await b.finding(id)).fixes.map((f: { key: string }) => f.key)).toEqual([FIX_KEY[id]]);
      expect(await b.page.evaluate((p) => (window as any).__pmTester.session.getState().board.hardware.fault(p), id)).toBe("reversed"); // eslint-disable-line @typescript-eslint/no-explicit-any
      return;
    }

    if (verdict === "dead") {
      await expect(fix).toHaveCount(0);
      await expect(diag).toBeVisible();
      if (c.obs) {
        const btn = b.page.getByTestId(`diag-obs-${id}-${c.obs}`);
        if ((await btn.getAttribute("aria-checked")) !== "true") await btn.click();
      }
      await b.settle();
      await expect(diag, `first Diagnose cause (order: ${await diag.getAttribute("data-order")})`).toHaveAttribute("data-top", c.top!);
      await b.shot(b.card(id), shot);

      // repaired at the bench: re-test, as labelled, OK
      await b.setFault(c.part, "");
      if (c.part === "force" || c.part === "depth") await b.page.waitForFunction((p) => !(window as any).__pmTester.session.getState().partCodes[p], c.part, { timeout: 5_000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
      await expectSeen(b, c.part, "as-labelled");
      await b.click(`verdict-${id}-ok`);
      await b.expectStatus(id, "ok");
      await expect(diag).toHaveCount(0);
      return;
    }

    // still works as labelled
    await expect(fix).toHaveCount(0);
    await expect(diag).toHaveCount(0);
    await b.shot(b.card(id), shot);
    if (c.after) await c.after(b);
  });
}

test("load cell: after a railed reading is fixed, the page does not take the rail for a push", async ({ bench: b }) => {
  await b.setFault("force", "railed");
  await expect(b.card("force")).toContainText("At full scale");
  await b.setFault("force", "");
  await expect(b.card("force")).toContainText("Sending samples");
  await b.settle();
  // no Tare: the baseline must have been re-taken when the reading came back
  await expect(b.page.getByTestId("suggest-force")).toContainText("No push seen yet");
  await b.click("sim-push-force");
  await expect(b.page.getByTestId("suggest-force")).toContainText("rose by up to");
  const by = Number(/rose by up to (\d+)/.exec(await b.page.getByTestId("suggest-force").innerText())?.[1]);
  expect(by, "counts for a 1 N push (about 20000 on the simulated bar)").toBeGreaterThan(10_000);
  expect(by).toBeLessThan(40_000);
  await b.click("sim-push-force");
});
