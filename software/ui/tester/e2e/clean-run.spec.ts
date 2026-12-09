// A clean bring-up on a healthy simulated board: every card tested the way a person would, card by card, in the
// page's order, each verdict chosen from what the bench did. Ends at 11 of 11 OK.
import { CARD_N, GOOD_METER, expect, test, type CardId, type Part } from "./bench";
import { expectSeen } from "./probes";

const PARTS: Part[] = ["board", "enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth"];
const ALL: CardId[] = ["board", "meter", "enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth", "all"];

test("clean run: every card tested on a healthy board reaches 11 of 11 OK", async ({ bench: b }) => {
  for (const id of ALL) await b.expectStatus(id, "unchecked");
  await expect(b.page.getByTestId("summary")).toHaveText("0 of 11 checked");

  // 1, then 2 (typed meter readings), then 3 to 10
  await expectSeen(b, "board", "as-labelled");
  await b.click("board-scan");
  expect(await b.result("board")).toContain("0x36");
  await b.click("verdict-board-ok");
  for (const [k, v] of Object.entries(GOOD_METER)) await b.page.getByTestId(`meter-input-${k}`).fill(v);
  await b.expectStatus("meter", "ok");
  for (const part of PARTS.slice(1)) {
    await expectSeen(b, part, "as-labelled");
    await b.click(`verdict-${part}-ok`);
    await b.expectStatus(part, "ok");
    // a healthy part never shows a fix line or a Diagnose panel
    await expect(b.page.getByTestId(`fix-${part}`)).toHaveCount(0);
    await expect(b.page.getByTestId(`diagnose-${part}`)).toHaveCount(0);
  }

  // 11: the whole sequence, then one ring and back
  await b.click("all-run");
  await b.click("confirm-dialog-ok");
  expect(await b.result("all", 60_000)).toContain("completed");
  await expect(b.page.locator('[data-testid="all-steps"] li[data-state="stopped"]')).toHaveCount(0);
  await b.click("all-ring");
  expect(await b.result("all", 90_000)).toContain("One ring completed");
  await b.click("verdict-all-ok");

  for (const id of ALL) await b.expectStatus(id, "ok");
  await expect(b.page.getByTestId("summary")).toHaveText("11 of 11 checked");
  // the ladder agrees with the cards
  for (const id of ALL) await expect(b.page.getByTestId(`ladder-${id}`)).toContainText("OK");
  // every verdict carries the readings it was given on
  for (const id of PARTS) expect(Object.keys((await b.finding(id)).readings).length, `${id} readings`).toBeGreaterThan(0);

  await b.page.evaluate(() => window.scrollTo(0, 0));
  await b.shotPage("clean-00-fold-1440.png");
  await b.shotPage("clean-00-page-1440.png", true);
  for (const id of ALL) await b.shot(b.card(id), `clean-${String(CARD_N[id]).padStart(2, "0")}-${id}-ok.png`);
});
