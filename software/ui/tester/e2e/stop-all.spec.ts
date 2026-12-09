// Stop all (the button, and Esc) mid-motion: the machine stops where it is, the drivers and the servo let go, and
// the card says it was stopped. Checked on the simulated bench, not only in the page's words.
import { expect, test, type Bench } from "./bench";

/** Wait until the bench shows the part really moving. */
async function waitMoving(b: Bench, what: "adv" | "rot") {
  await expect
    .poll(async () => (await b.phys())[what].feel, { timeout: 5_000, intervals: [30] })
    .toBe("turning");
}

/** Two bench samples 400 ms apart: nothing moved in between. */
async function expectStill(b: Bench) {
  const a = await b.phys();
  await b.page.waitForTimeout(400);
  const c = await b.phys();
  expect(c.adv.mm, "carriage still").toBeCloseTo(a.adv.mm, 3);
  expect(c.rot.deg, "shaft still").toBeCloseTo(a.rot.deg, 3);
  expect(c.servo.hornDeg, "tip still").toBeCloseTo(a.servo.hornDeg, 3);
  return c;
}

test("Stop all button stops a 10 mm advance mid-move and releases the drivers", async ({ bench: b }) => {
  await b.stepSize("adv", "10 mm");
  const start = await b.phys();
  await b.click("adv-toward");
  await waitMoving(b, "adv");
  await b.page.waitForTimeout(500);
  await b.click("stop-all");
  const text = await b.result("adv");
  expect(text).toContain("Stopped after");
  expect(text).toContain("Stop all");
  // a stopped move does not get the "done" tick
  await expect(b.page.getByTestId("result-adv")).toHaveAttribute("data-tone", "info");
  const end = await expectStill(b);
  const moved = end.adv.mm - start.adv.mm;
  expect(moved, "stopped part way").toBeGreaterThan(0.3);
  expect(moved, "stopped part way").toBeLessThan(9);
  expect(end.driversLive, "drivers released by Stop all").toBe(false);
  expect(end.adv.feel).toBe("free");
  expect((await b.io()).en).toBe(false);
  await b.shot(b.card("adv"), "stop-01-adv-button.png");
});

test("Esc stops a 45° turn mid-move, even with the cursor in a note field", async ({ bench: b }) => {
  await b.stepSize("rot", "45°");
  const start = await b.phys();
  await b.click("rot-plus");
  await waitMoving(b, "rot");
  await b.page.getByTestId("note-rot").click();
  await b.page.waitForTimeout(400);
  await b.page.keyboard.press("Escape");
  const text = await b.result("rot");
  expect(text).toContain("Stopped after");
  await expect(b.page.getByTestId("result-rot")).toHaveAttribute("data-tone", "info");
  const end = await expectStill(b);
  const moved = end.rot.deg - start.rot.deg;
  expect(moved).toBeGreaterThan(0.5);
  expect(moved).toBeLessThan(44);
  expect(end.driversLive).toBe(false);
});

test("Stop all stops the card 11 sequence at the step it was on and lets the servo go", async ({ bench: b }) => {
  await b.click("all-run");
  await b.click("confirm-dialog-ok");
  // wait until the sequence has the servo attached (the step after the two motor moves)
  await expect.poll(async () => (await b.phys()).servo.pulses, { timeout: 30_000, intervals: [50] }).toBe(true);
  await b.click("stop-all");
  expect(await b.result("all")).toContain("stopped");
  await expect(b.page.locator('[data-testid="all-steps"] li[data-state="stopped"]')).toHaveCount(1);
  const end = await expectStill(b);
  expect(end.servo.pulses, "servo pulses off after Stop all").toBe(false);
  expect(end.driversLive).toBe(false);
  await b.click("verdict-all-stopped");
  await b.expectStatus("all", "attention");
  expect((await b.finding("all")).reason).toContain("Stop all");
  await b.shot(b.card("all"), "stop-02-all-sequence.png");
});

test("Stop all stays on screen at every scroll position", async ({ bench: b }) => {
  for (const y of [0, 2000, 100_000]) {
    await b.page.evaluate((yy) => window.scrollTo(0, yy), y);
    await expect(b.page.getByTestId("stop-all")).toBeInViewport();
  }
  // also with the debug panel open above the cards
  await b.click("debug-toggle");
  await expect(b.page.getByTestId("debug-panel")).toBeVisible();
  await expect(b.page.getByTestId("stop-all")).toBeInViewport();
  await expect(b.page.getByTestId("stop-all")).toBeEnabled();
});
