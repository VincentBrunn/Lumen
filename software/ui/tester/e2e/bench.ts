// Shared helpers for the end-to-end tests: a `bench` fixture that opens the page on the simulated board, the
// person's view of the bench (what they would see and feel, from the simulated hardware), and screenshots.
// Every test fails if the page logs a console error.
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export { expect };

/** Screenshots land in docs/bench/shots/<theme>/. */
export const SHOTS = fileURLToPath(new URL("../../../docs/bench/shots/", import.meta.url));

export type CardId = "board" | "meter" | "enable" | "adv" | "rot" | "servo" | "advHome" | "rotHome" | "force" | "depth" | "all";
export type Part = "board" | "enable" | "adv" | "rot" | "servo" | "advHome" | "rotHome" | "force" | "depth";
export const CARD_N: Record<CardId, number> = { board: 1, meter: 2, enable: 3, adv: 4, rot: 5, servo: 6, advHome: 7, rotHome: 8, force: 9, depth: 10, all: 11 };

/** What a person at the bench would see and feel (SimHardware.physical()). */
export interface Phys {
  led: boolean;
  driversLive: boolean;
  adv: { mm: number; feel: "free" | "holding" | "turning" | "buzzing"; atHardStop: boolean };
  rot: { deg: number; feel: "free" | "holding" | "turning" | "buzzing" };
  servo: { pulses: boolean; hornDeg: number; stalled: boolean };
  advSwitchPressed: boolean;
  vaneInSlot: boolean;
  tipPushN: number;
}

/** Typical meter readings of a healthy machine (card 2). */
export const GOOD_METER: Record<string, string> = { r12: "OL", r5: "12k", r33: "850", advA: "2.1", advB: "2.0", rotA: "2,2", rotB: "2.1", buck: "5.20", vrefAdv: "0.80", vrefRot: "0.81" };

/* eslint-disable @typescript-eslint/no-explicit-any -- window.__pmTester is the page's test handle (src/main.tsx) */

export class Bench {
  readonly theme: string;
  constructor(
    readonly page: Page,
    theme: string,
  ) {
    this.theme = theme;
  }

  async open() {
    await this.page.goto("/");
    await this.page.waitForSelector('[data-link="open"]', { timeout: 30_000 });
    await this.page.waitForFunction(() => !!(window as any).__pmTester.session.getState().io, null, { timeout: 10_000 });
  }

  card(id: CardId): Locator {
    return this.page.getByTestId(`card-${id}`);
  }
  status(id: CardId) {
    return this.card(id).getAttribute("data-status");
  }
  async expectStatus(id: CardId, kind: string) {
    await expect(this.card(id)).toHaveAttribute("data-status", kind);
  }
  click(testId: string) {
    return this.page.getByTestId(testId).click();
  }

  /** Wait for the card's result line to settle (not busy) and return its text. */
  async result(id: CardId, timeout = 25_000) {
    await this.page.waitForFunction(
      (i) => {
        const el = document.querySelector(`[data-testid="result-${i}"]`);
        return !!el && el.getAttribute("data-tone") !== "busy";
      },
      id,
      { timeout },
    );
    return this.page.getByTestId(`result-${id}`).innerText();
  }

  phys(): Promise<Phys> {
    return this.page.evaluate(() => (window as any).__pmTester.session.getState().board.physical());
  }
  io(): Promise<any> {
    return this.page.evaluate(() => (window as any).__pmTester.session.getState().io);
  }
  cfg(): Promise<any> {
    return this.page.evaluate(() => (window as any).__pmTester.session.getState().cfg);
  }
  finding(id: CardId): Promise<any> {
    return this.page.evaluate((i) => (window as any).__pmTester.findings.getState().cards[i], id);
  }

  /** Wait until the page has two io samples newer than now (the stream is 10 Hz). */
  async settle() {
    const t0 = await this.page.evaluate(() => (window as any).__pmTester.session.getState().io?.t ?? 0);
    await this.page.waitForFunction((t) => ((window as any).__pmTester.session.getState().io?.t ?? 0) > t + 150, t0, { timeout: 5_000 });
  }

  /** Break (or repair, with "") a part with the Simulated bench panel's own select, as a person would. */
  async setFault(part: Part, kind: string) {
    const toggle = this.page.getByTestId("sim-bench-toggle");
    const select = this.page.getByTestId(`fault-${part}`);
    // the trigger's aria-expanded is the panel's state (visibility lags behind it while it opens or closes)
    const expanded = async () => (await toggle.getAttribute("aria-expanded")) === "true";
    if (!(await expanded())) await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await select.selectOption(kind);
    await expect
      .poll(() => this.page.evaluate((p) => (window as any).__pmTester.session.getState().board.hardware.fault(p), part))
      .toBe(kind === "" ? null : kind);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(select).toBeHidden();
  }

  /** Run an action and sample the bench every 40 ms until the card's result line settles. */
  async watch(id: CardId, act: () => Promise<void>, timeout = 25_000) {
    const before = await this.phys();
    const samples: Phys[] = [];
    await act();
    const deadline = Date.now() + timeout;
    for (;;) {
      samples.push(await this.phys());
      const tone = await this.page.getByTestId(`result-${id}`).getAttribute("data-tone").catch(() => null);
      if (tone && tone !== "busy") break;
      if (Date.now() > deadline) throw new Error(`card ${id}: result line still busy after ${timeout} ms`);
      await this.page.waitForTimeout(40);
    }
    const text = await this.page.getByTestId(`result-${id}`).innerText();
    const after = await this.phys();
    return { before, after, samples, text };
  }

  async attachServo() {
    // a config change (Apply fix on card 6) releases the servo: read a fresh sample before deciding
    await this.settle();
    if (await this.page.evaluate(() => (window as any).__pmTester.session.getState().io?.servo.on)) return;
    await this.click("servo-attach");
    await this.click("confirm-dialog-ok");
    expect(await this.result("servo")).toContain("Attached");
    await expect.poll(async () => (await this.io()).servo.on).toBe(true);
  }

  /** Choose a step size on a card (a segment button labelled e.g. "5 mm" or "15°"). */
  async stepSize(id: CardId, label: string) {
    await this.card(id).getByText(label, { exact: true }).click();
  }

  /** Element screenshot to docs/bench/shots/<theme>/<file>, with the sticky top bar out of the way. */
  async shot(loc: Locator, file: string) {
    const dir = join(SHOTS, this.theme);
    mkdirSync(dir, { recursive: true });
    await this.page.evaluate(() => document.querySelector("header")?.style.setProperty("position", "static"));
    await loc.scrollIntoViewIfNeeded();
    await this.page.mouse.move(0, 0);
    await this.page.waitForTimeout(150);
    const box = await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    });
    await this.page.screenshot({ path: join(dir, file), fullPage: true, clip: box });
    await this.page.evaluate(() => document.querySelector("header")?.style.removeProperty("position"));
  }
  async shotPage(file: string, fullPage = false) {
    const dir = join(SHOTS, this.theme);
    mkdirSync(dir, { recursive: true });
    await this.page.mouse.move(0, 0);
    await this.page.waitForTimeout(150);
    await this.page.screenshot({ path: join(dir, file), fullPage });
  }

  /** Horizontal overflow of the whole page in px (0 = none). */
  overflow() {
    return this.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  }
}

export const test = base.extend<{ consoleErrors: string[]; bench: Bench }>({
  consoleErrors: [
    async ({ page }, use, info) => {
      const errors: string[] = [];
      const details: Promise<string>[] = [];
      // React's console errors carry no stack of the setState that caused them: add one for the report
      await page.addInitScript(() => {
        Error.stackTraceLimit = 60;
        const orig = console.error.bind(console);
        console.error = (...a: unknown[]) => orig(...a, `\n[stack] ${new Error().stack ?? ""}`);
      });
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        errors.push(m.text());
        // React puts the component stack in the later arguments: keep it for the report
        details.push(Promise.all(m.args().map((a) => a.jsonValue().then(String, () => "?"))).then((a) => a.join("\n").slice(0, 3000), () => ""));
      });
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}\n${e.stack ?? ""}`));
      await use(errors);
      if (errors.length) writeFileSync(info.outputPath("console-errors.txt"), (await Promise.all(details)).join("\n=====\n") + "\n\n" + errors.join("\n"));
      expect(errors, "console errors on the page").toEqual([]);
    },
    { auto: true },
  ],
  bench: async ({ page }, use, info) => {
    const b = new Bench(page, info.project.name);
    await b.open();
    await use(b);
  },
});
