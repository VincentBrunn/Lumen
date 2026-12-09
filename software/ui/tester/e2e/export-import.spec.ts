// Export findings → JSON file → Import, in the same browser after Clear all and in a fresh browser with nothing
// stored. The file carries the timestamp, firmware, per-card verdict, note, readings and fixes, the meter lines
// and the full device config; Import restores the findings exactly and leaves the device config alone.
import { readFileSync } from "node:fs";
import { GOOD_METER, expect, test, Bench, type CardId } from "./bench";
import { expectSeen } from "./probes";

/* eslint-disable @typescript-eslint/no-explicit-any -- window.__pmTester */
const cardsJson = (b: Bench) => b.page.evaluate(() => JSON.stringify((window as any).__pmTester.findings.getState().cards));
const meterJson = (b: Bench) => b.page.evaluate(() => JSON.stringify(Object.entries((window as any).__pmTester.findings.getState().meter).sort()));

test("export → import round-trips the findings", async ({ bench: b, browser }, info) => {
  // a realistic session: a reversed advance fixed in software, a dead load cell, an OK board, notes, the meter
  await b.setFault("adv", "reversed");
  await expectSeen(b, "adv", "other-way");
  await b.click("verdict-adv-reversed");
  await b.click("apply-fix-adv");
  await expectSeen(b, "adv", "as-labelled");
  await b.click("verdict-adv-ok");
  await b.setFault("force", "dead");
  await expectSeen(b, "force", "nothing");
  await b.click("verdict-force-dead");
  await expectSeen(b, "board", "as-labelled");
  await b.click("verdict-board-ok");
  for (const [k, v] of Object.entries(GOOD_METER)) await b.page.getByTestId(`meter-input-${k}`).fill(v);
  await b.page.getByTestId("meter-input-buck").fill("5.31");
  await b.page.getByTestId("note-adv").fill("Carriage ran away from the phantom; fixed in software (invert.advDir).");
  await b.page.getByTestId("note-force").fill("No change when pushed. Bar mounting?");
  await expect(b.page.getByTestId("summary")).toHaveText("4 of 11 checked · 1 no response · 1 needs attention");
  const summary = await b.page.getByTestId("summary").innerText();
  const before = await cardsJson(b);
  const meterBefore = await meterJson(b);

  // export
  await b.click("findings-menu");
  const [dl] = await Promise.all([b.page.waitForEvent("download"), b.click("export")]);
  expect(dl.suggestedFilename()).toMatch(/^bench-findings-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const file = info.outputPath("findings.json");
  await dl.saveAs(file);
  const ex = JSON.parse(readFileSync(file, "utf8"));
  expect(ex.format).toBe("pm-bench-findings");
  expect(Number.isNaN(Date.parse(ex.exportedAt))).toBe(false);
  expect(ex.summary).toBe(summary);
  expect(ex.deviceConfigSaved).toBe(true);
  expect(ex.board.fw).toBe("0.1.0");
  expect(ex.cards).toHaveLength(11);
  const card = (id: CardId) => ex.cards.find((c: { id: string }) => c.id === id);
  expect(card("adv").verdict).toBe("ok");
  expect(card("adv").fixes.map((f: { key: string }) => f.key)).toEqual(["advDir"]);
  expect(card("adv").note).toContain("fixed in software");
  expect(card("force").verdict).toBe("dead");
  expect(card("force").note).toContain("Bar mounting");
  expect(Object.keys(card("adv").readings).length).toBeGreaterThan(0);
  expect(card("rot").verdict).toBeNull();
  expect(ex.deviceConfig.invert.advDir).toBe(true);
  expect(ex.deviceConfig.servo).toBeTruthy();
  expect(ex.meter.find((m: { id: string }) => m.id === "buck")).toMatchObject({ reading: "5.31", state: "out" });

  // same browser: Clear all, then Import
  await b.click("findings-menu");
  await b.click("clear");
  await b.click("clear-confirm");
  await expect(b.page.getByTestId("summary")).toHaveText("0 of 11 checked");
  await b.page.getByTestId("import-file").setInputFiles(file);
  await expect(b.page.getByTestId("summary")).toHaveText(summary);
  expect(await cardsJson(b)).toBe(before);
  expect(await meterJson(b)).toBe(meterBefore);
  await b.expectStatus("adv", "ok");
  await b.expectStatus("force", "dead");
  await b.expectStatus("meter", "attention");
  await expect(b.page.getByTestId("note-adv")).toHaveValue(/fixed in software/);

  // a fresh browser with nothing stored: Import restores the same findings
  const ctx = await browser.newContext({ colorScheme: info.project.use.colorScheme, viewport: { width: 1440, height: 900 } });
  const page2 = await ctx.newPage();
  const errors: string[] = [];
  page2.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const b2 = new Bench(page2, info.project.name);
  await b2.open();
  await expect(page2.getByTestId("summary")).toHaveText("0 of 11 checked");
  await page2.getByTestId("import-file").setInputFiles(file);
  await expect(page2.getByTestId("summary")).toHaveText(summary);
  expect(await cardsJson(b2)).toBe(before);
  expect(await meterJson(b2)).toBe(meterBefore);
  // Import never pushes device settings: this board still has its own (default) config
  expect((await b2.cfg()).invert.advDir).toBe(false);
  expect(errors).toEqual([]);
  await ctx.close();

  // a foreign file is refused and changes nothing
  await b.page.getByTestId("import-file").setInputFiles({ name: "nope.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(b.page.getByText("Import failed")).toBeVisible({ timeout: 15_000 });
  expect(await cardsJson(b)).toBe(before);
});
