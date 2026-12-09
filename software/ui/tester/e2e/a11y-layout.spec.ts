// axe (all rules axe-core runs by default, WCAG 2.x A/AA and best practices) on the whole page in its quiet state,
// in a busy state with every kind of panel open, and with each dialog and menu open: 0 violations.
// Layout: no horizontal overflow, no card wider than its box and nothing in the top bar off screen, at 1440×900
// and 1920×1080, quiet and busy.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Bench } from "./bench";
import { expectSeen } from "./probes";

async function axe(b: Bench, label: string) {
  await b.page.mouse.move(0, 0);
  await b.page.waitForTimeout(250); // let dialogs finish opening
  const r = await new AxeBuilder({ page: b.page }).analyze();
  const lines = r.violations.flatMap((v) => v.nodes.slice(0, 4).map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(1).join(" ")}`));
  expect(lines, `axe violations, ${label}`).toEqual([]);
  expect(r.passes.length, "axe ran its rules").toBeGreaterThan(20);
}

/** Every kind of panel open at once: fix line, re-test, Diagnose, suggestions, debug pins, the simulated bench. */
async function busy(b: Bench) {
  await b.setFault("adv", "reversed");
  await expectSeen(b, "adv", "other-way");
  await b.click("verdict-adv-reversed"); // fix line
  await b.setFault("rot", "reversed");
  await expectSeen(b, "rot", "other-way");
  await b.click("verdict-rot-reversed");
  await b.click("apply-fix-rot"); // re-test panel
  await b.setFault("servo", "dead");
  await expectSeen(b, "servo", "nothing");
  await b.click("verdict-servo-dead"); // Diagnose with observations
  await b.page.getByTestId("diag-obs-servo-silent").click();
  await b.setFault("depth", "missing");
  await b.click("verdict-depth-dead"); // Diagnose with an I²C helper
  await b.setFault("force", "noisy");
  await expect(b.page.getByTestId("suggest-force")).toContainText("Noisy", { timeout: 8_000 });
  await b.page.getByTestId("meter-input-buck").fill("4.1");
  await b.page.getByTestId("meter-input-advA").fill("abc");
  await b.click("sim-hold-advHome");
  await b.click("debug-toggle");
  await expect(b.page.getByTestId("debug-panel")).toBeVisible();
  await b.click("sim-bench-toggle");
  await expect(b.page.getByTestId("fault-adv")).toBeVisible();
  await b.settle();
}

test("axe: 0 violations on the quiet page", async ({ bench: b }) => {
  await axe(b, "quiet page");
});

test("axe: 0 violations with every kind of panel open", async ({ bench: b }) => {
  await busy(b);
  await axe(b, "busy page");
});

test("axe: 0 violations with each dialog and menu open", async ({ bench: b }) => {
  // servo attach confirm
  await b.click("servo-attach");
  await expect(b.page.getByTestId("confirm-dialog-ok")).toBeVisible();
  await axe(b, "attach confirm dialog");
  await b.page.keyboard.press("Escape");
  // card 11 confirm
  await b.click("all-run");
  await expect(b.page.getByTestId("confirm-dialog-ok")).toBeVisible();
  await axe(b, "sequence confirm dialog");
  await b.page.keyboard.press("Escape");
  // findings menu, then Clear all confirm
  await b.click("findings-menu");
  await expect(b.page.getByTestId("export")).toBeVisible();
  await axe(b, "findings menu");
  await b.click("clear");
  await expect(b.page.getByTestId("clear-confirm")).toBeVisible();
  await axe(b, "clear-all confirm");
  await b.page.keyboard.press("Escape");
  // theme menu
  await b.page.getByRole("button", { name: /Change theme/ }).click();
  await expect(b.page.getByRole("menuitemradio", { name: "Dark" })).toBeVisible();
  await axe(b, "theme menu");
  await b.page.keyboard.press("Escape");
  // settings
  await b.click("settings");
  await expect(b.page.getByTestId("landmark-plus")).toBeVisible();
  await axe(b, "settings dialog");
  await b.page.keyboard.press("Escape");
  // flash
  await b.click("flash-open");
  await expect(b.page.getByTestId("flash-dialog")).toBeVisible();
  await b.page.waitForFunction(() => document.querySelector('[data-testid="flash-image"]')?.getAttribute("data-state") !== "loading", null, { timeout: 10_000 });
  await axe(b, "flash dialog");
  await b.page.keyboard.press("Escape");
});

for (const [w, h] of [
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`layout at ${w}×${h}: no overflow, quiet and busy`, async ({ bench: b }) => {
    await b.page.setViewportSize({ width: w, height: h });
    const check = async (label: string) => {
      await b.page.waitForTimeout(200);
      expect(await b.overflow(), `page overflow (px), ${label}`).toBeLessThanOrEqual(0);
      const wide = await b.page.evaluate(() =>
        [...document.querySelectorAll('[data-testid^="card-"], [data-testid="debug-panel"], [data-testid="sim-bench"], header')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.getAttribute("data-testid") ?? el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
      );
      expect(wide, `boxes wider than themselves, ${label}`).toEqual([]);
      const off = await b.page.evaluate((vw) =>
        [...document.querySelectorAll("header *")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5);
          })
          .map((el) => el.getAttribute("data-testid") ?? el.tagName),
        w,
      );
      expect(off, `top bar items off screen, ${label}`).toEqual([]);
      await expect(b.page.getByTestId("stop-all")).toBeInViewport();
    };
    await check("quiet");
    await b.page.evaluate(() => window.scrollTo(0, 0));
    await b.shotPage(`layout-quiet-${w}.png`);
    await busy(b);
    await check("busy");
    await b.page.evaluate(() => window.scrollTo(0, 0));
    await b.shotPage(`layout-busy-${w}.png`);
    await b.shotPage(`layout-busy-${w}-full.png`, true);
  });
}
