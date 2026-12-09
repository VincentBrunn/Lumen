// Every card in every verdict state, on the simulated board, in both themes. Also walks the Apply fix flow with a
// re-test on all 8 cards that have a fix, the meter lines, the card 11 run, Stop all mid-move and export -> import.
// Fails (exit 1) on any console error or failed check.
//
// Usage (tester running on 5300, `npm run tester`):
//   node ui/tester/qa/states.mjs [outDir=docs/bench/shots] [--theme light|dark|both] [--width 1440 --height 900]
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const out = args[0] && !args[0].startsWith("--") ? args[0] : "docs/bench/shots";
const themes = opt("theme", "both") === "both" ? ["light", "dark"] : [opt("theme")];
const width = Number(opt("width", 1440));
const height = Number(opt("height", 900));
const URL = "http://localhost:5300/";

const FIX_CARDS = ["enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth"];
const VERDICTS = {
  board: ["ok", "dead"],
  enable: ["ok", "reversed", "dead"],
  adv: ["ok", "reversed", "dead"],
  rot: ["ok", "reversed", "dead"],
  servo: ["ok", "reversed", "dead"],
  advHome: ["ok", "reversed", "dead"],
  rotHome: ["ok", "reversed", "dead"],
  force: ["ok", "reversed", "dead"],
  depth: ["ok", "reversed", "dead"],
  all: ["ok", "stopped"],
};
const KIND = { ok: "ok", reversed: "reversed", dead: "dead", stopped: "attention" };

let failures = 0;
let consoleErrors = 0;
const check = (cond, msg) => {
  if (cond) console.log(`  ok   ${msg}`);
  else {
    failures++;
    console.log(`  FAIL ${msg}`);
  }
};

const browser = await chromium.launch();
for (const theme of themes) {
  console.log(`\n== ${theme} ${width}x${height}`);
  const dir = join(out, theme);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme, acceptDownloads: true, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") {
      consoleErrors++;
      console.log(`  console.error: ${m.text()}`);
    }
  });
  page.on("pageerror", (e) => {
    consoleErrors++;
    console.log(`  pageerror: ${e.message}`);
  });
  await page.goto(URL);
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  await page.waitForTimeout(500);

  const card = (id) => page.getByTestId(`card-${id}`);
  const status = (id) => card(id).getAttribute("data-status");
  const shot = async (id, state) => {
    await card(id).scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await card(id).screenshot({ path: join(dir, `${String(cardN[id]).padStart(2, "0")}-${id}-${state}.png`) });
  };
  const waitResult = async (id, timeout = 20000) => {
    await page.waitForFunction((i) => {
      const el = document.querySelector(`[data-testid="result-${i}"]`);
      return el && el.getAttribute("data-tone") !== "busy";
    }, id, { timeout });
    return page.getByTestId(`result-${id}`).innerText();
  };
  const click = (tid) => page.getByTestId(tid).click();

  // ---- board picker: a failed USB connect (no port chosen = the user cancelled Chrome's picker) must raise the
  // "Not connected" toast without React console errors, from the USB segment and from the Connect button.
  console.log("board picker");
  const errsBefore = consoleErrors;
  const toast = page.locator('[data-scope="toast"][data-part="root"]').filter({ hasText: "Not connected" });
  await page.locator("header").getByText("USB", { exact: true }).click();
  await page.waitForSelector('[data-link="closed"]', { timeout: 10000 });
  await toast.first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(1500);
  check((await toast.count()) === 1, "USB with no port chosen -> one Not connected toast");
  await click("connect");
  await page.waitForTimeout(1500);
  check((await toast.count()) === 2, "Connect with no port chosen -> another Not connected toast");
  check(consoleErrors === errsBefore, `failed USB connects log no console errors (${consoleErrors - errsBefore})`);
  await page.locator("header").getByText("Simulated board", { exact: true }).click();
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  // let the two error toasts (8 s each) time out so they don't sit over the card screenshots
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => !document.querySelector('[data-scope="toast"][data-part="root"]'), null, { timeout: 20000 });

  const cardN ={ board: 1, meter: 2, enable: 3, adv: 4, rot: 5, servo: 6, advHome: 7, rotHome: 8, force: 9, depth: 10, all: 11 };

  // ---- 1 board: actions first, so the readouts are filled in the shots
  console.log("card 1");
  await click("board-identify");
  check((await waitResult("board")).includes("blinked"), "Identify completes");
  await click("board-scan");
  check((await waitResult("board")).includes("0x36"), "I²C scan finds 0x36");

  // ---- every verdict state of every card with verdict buttons
  for (const id of Object.keys(VERDICTS)) {
    if (id === "all") continue;
    console.log(`card ${cardN[id]} ${id}`);
    check((await status(id)) === "unchecked", `${id}: starts Not checked`);
    await shot(id, "unchecked");
    for (const v of VERDICTS[id]) {
      await click(`verdict-${id}-${v}`);
      check((await status(id)) === KIND[v], `${id}: verdict ${v} -> chip ${KIND[v]}`);
      if (v === "reversed") check(await page.getByTestId(`fix-${id}`).isVisible(), `${id}: reversed shows the fix line and Apply fix`);
      if (v === "dead" || v === "ok") check((await page.getByTestId(`fix-${id}`).count()) === 0, `${id}: no fix line for ${v}`);
      await shot(id, v);
    }
  }

  // ---- Apply fix + re-test on every card that has a fix
  const retest = {
    enable: async () => {
      await click("enable-on");
      await waitResult("enable");
    },
    adv: async () => {
      await click("adv-toward");
      await waitResult("adv");
    },
    rot: async () => {
      await click("rot-plus");
      await waitResult("rot");
    },
    servo: async () => {
      await click("servo-attach");
      await click("confirm-dialog-ok");
      await waitResult("servo");
      await click("servo-out");
      await waitResult("servo");
    },
    advHome: async () => {
      for (let i = 0; i < 2; i++) {
        await click("sim-hold-advHome");
        await page.waitForTimeout(350);
      }
    },
    rotHome: async () => {
      for (let i = 0; i < 2; i++) {
        await click("sim-hold-rotHome");
        await page.waitForTimeout(350);
      }
    },
    force: async () => {
      await click("sim-push-force");
      await page.waitForTimeout(500);
      await click("sim-push-force");
      await page.waitForTimeout(300);
    },
    depth: async () => {
      await click("depth-out");
      await waitResult("depth");
      await page.waitForTimeout(400);
    },
  };
  // Make each part really reversed on the simulated bench, so the fix makes the machine right again.
  await page.evaluate((parts) => {
    const b = window.__pmTester.session.getState().board;
    for (const p of parts) b.setFault(p, "reversed");
  }, FIX_CARDS);
  for (const id of FIX_CARDS) {
    console.log(`fix ${id}`);
    await click(`verdict-${id}-reversed`);
    await click(`apply-fix-${id}`);
    await page.getByTestId(`retest-${id}`).waitFor({ timeout: 5000 });
    check((await status(id)) === "retest", `${id}: Apply fix -> chip "Fix applied: re-test"`);
    check(await page.getByTestId(`verdict-${id}-ok`).isDisabled(), `${id}: "as labelled" locked until re-tested`);
    await shot(id, "retest");
    await retest[id]();
    await page.waitForFunction((i) => !document.querySelector(`[data-testid="verdict-${i}-ok"]`)?.hasAttribute("disabled"), id, { timeout: 5000 }).catch(() => undefined);
    check(await page.getByTestId(`verdict-${id}-ok`).isEnabled(), `${id}: "as labelled" available after the re-test`);
    await click(`verdict-${id}-ok`);
    check((await status(id)) === "ok", `${id}: OK after Apply fix + re-test`);
    await shot(id, "ok-after-fix");
  }
  const cfg = await page.evaluate(() => window.__pmTester.session.getState().cfg);
  check(cfg && Object.values(cfg.invert).every((v) => v === true), "every fix flag is on in the device config");

  // ---- 2 meter
  console.log("card 2 meter");
  await shot("meter", "unchecked");
  const meterIn = { r12: "OL", r5: "12k", r33: "850", advA: "2.1", advB: "2.0", rotA: "2,2", rotB: "2.1", buck: "5.20", vrefAdv: "0.80", vrefRot: "0.81" };
  await page.getByTestId("meter-input-r12").fill("OL");
  await page.getByTestId("meter-input-advA").fill("2.1");
  check((await status("meter")) === "unchecked", "meter: partly entered stays Not checked (n of 10)");
  await shot("meter", "partial");
  for (const [k, v] of Object.entries(meterIn)) await page.getByTestId(`meter-input-${k}`).fill(v);
  check((await status("meter")) === "ok", "meter: all ten in range -> OK");
  await shot("meter", "ok");
  await page.getByTestId("meter-input-advB").fill("0.2");
  await page.getByTestId("meter-input-buck").fill("abc");
  check((await status("meter")) === "attention", "meter: out of range / not a number -> attention");
  check((await page.getByTestId("meter-advB").getAttribute("data-state")) === "out", "meter: 0.2 Ω coil is out of range");
  check((await page.getByTestId("meter-buck").getAttribute("data-state")) === "unreadable", "meter: abc is not a number");
  await shot("meter", "attention");
  await page.getByTestId("meter-input-advB").fill("2.0");
  await page.getByTestId("meter-input-buck").fill("5.21");
  check((await status("meter")) === "ok", "meter: back to OK");

  // ---- Stop all mid-move
  console.log("stop all");
  await page.getByTestId("card-adv").getByText("10 mm", { exact: true }).click();
  await click("adv-away");
  await page.waitForTimeout(700);
  await page.keyboard.press("Escape");
  const stopText = await waitResult("adv");
  check(stopText.includes("Stopped after") && stopText.includes("Stop all"), `Esc stops a 10 mm move: "${stopText}"`);
  await shot("adv", "stopped-by-esc");
  await click("stop-all");

  // ---- 11 all together
  console.log("card 11");
  await shot("all", "unchecked");
  await click("all-run");
  await click("confirm-dialog-ok");
  const seq = await waitResult("all", 40000);
  check(seq.includes("completed"), `sequence completes on a healthy sim: "${seq}"`);
  await shot("all", "run-completed");
  // one ring and back
  await page.evaluate(() => {
    window.__ringEv = [];
    window.__pmTester.session.getState().board.onEvent((e) => e.ev !== "io" && window.__ringEv.push(JSON.stringify(e)));
  });
  const deg0 = await page.evaluate(() => window.__pmTester.session.getState().io.rot.deg);
  await click("all-ring");
  const ringText = await waitResult("all", 90000);
  // The io stream is 10 Hz, so the sample in the store when the result line appears can be up to 100 ms old (still
  // mid-deceleration). Wait for an io sample stamped after the result, with the rotation stopped, then read it.
  const tAtResult = await page.evaluate(() => window.__pmTester.session.getState().io.t);
  await page.waitForFunction((t0) => {
    const io = window.__pmTester.session.getState().io;
    return io && io.t > t0 && !io.rot.mv;
  }, tAtResult, { timeout: 5000 });
  const deg1 = await page.evaluate(() => window.__pmTester.session.getState().io.rot.deg);
  check(ringText.includes("One ring completed"), `one ring completes: "${ringText}"`);
  if (Math.abs(deg1 - deg0) >= 0.1) console.log(await page.evaluate(() => window.__ringEv.filter((e) => !e.includes('"ack"')).join("\n")));
  check(Math.abs(deg1 - deg0) < 0.1, `one ring ends where it started (${deg0.toFixed(2)}° -> ${deg1.toFixed(2)}°)`);
  await shot("all", "ring-completed");
  await click("verdict-all-ok");
  check((await status("all")) === "ok", "all: Completed -> OK");
  await shot("all", "ok");
  // a run stopped with Esc
  await click("all-run");
  await click("confirm-dialog-ok");
  await page.waitForTimeout(1200);
  await page.keyboard.press("Escape");
  const seq2 = await waitResult("all", 20000);
  check(seq2.includes("stopped"), `Esc stops the sequence: "${seq2}"`);
  check((await page.locator('[data-testid="all-steps"] li[data-state="stopped"]').count()) === 1, "the step it stopped at is marked");
  await click("verdict-all-stopped");
  check((await status("all")) === "attention", "all: Stopped with reason -> chip Stopped");
  await shot("all", "stopped");
  const reason = await page.evaluate(() => window.__pmTester.findings.getState().cards.all.reason);
  check(typeof reason === "string" && reason.includes("Stop all"), `the stop reason is saved: "${reason}"`);
  await click("stop-all");

  // ---- notes
  await page.getByTestId("note-adv").fill("Carriage ran away from the phantom at first; fixed in software.");
  await page.getByTestId("note-meter").fill("Buck trimmed from 5.31 to 5.21 V.");

  // ---- summary chip
  const summary = await page.getByTestId("summary").innerText();
  check(/^\d+ of 11 checked/.test(summary), `summary chip: "${summary}"`);

  // ---- export -> clear -> import
  console.log("export / import");
  await click("findings-menu");
  const [dl] = await Promise.all([page.waitForEvent("download"), click("export")]);
  const file = join(out, `export-sample-${theme}.json`);
  await dl.saveAs(file);
  const exported = JSON.parse(readFileSync(file, "utf8"));
  check(exported.format === "pm-bench-findings" && exported.cards.length === 11, "export has 11 cards");
  check(exported.deviceConfig && exported.deviceConfig.invert && exported.board.fw === "0.1.0", "export carries the device config and firmware version");
  check(exported.cards.find((c) => c.id === "adv").note.includes("fixed in software"), "export carries the notes");
  check(exported.cards.find((c) => c.id === "adv").fixes.length >= 1, "export lists the applied fix");
  const before = await page.evaluate(() => JSON.stringify(window.__pmTester.findings.getState().cards));
  const sortedMeter = () => page.evaluate(() => JSON.stringify(Object.entries(window.__pmTester.findings.getState().meter).sort()));
  const meterBefore = await sortedMeter();
  await page.waitForTimeout(300);
  await click("findings-menu");
  await click("clear");
  await click("clear-confirm");
  check((await page.getByTestId("summary").innerText()).startsWith("0 of 11 checked"), "Clear all -> 0 of 11 checked");
  await page.getByTestId("import-file").setInputFiles(file);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => JSON.stringify(window.__pmTester.findings.getState().cards));
  const meterAfter = await sortedMeter();
  check(after === before, "import restores verdicts, notes, readings and fixes exactly");
  check(meterAfter === meterBefore, "import restores the meter readings");
  check((await page.getByTestId("summary").innerText()) === summary, "summary chip matches after import");
  // a bad file
  await page.getByTestId("import-file").setInputFiles({ name: "nope.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await page.getByText("Import failed").waitFor({ timeout: 15000 }); // toasts queue behind the three before it
  check(true, "a foreign file is refused with a message");
  check((await page.evaluate(() => JSON.stringify(window.__pmTester.findings.getState().cards))) === before, "a refused import changes nothing");

  // ---- persistence across a reload
  await page.reload();
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  check((await page.evaluate(() => JSON.stringify(window.__pmTester.findings.getState().cards))) === before, "verdicts and notes survive a reload");
  const cfg2 = await page.evaluate(() => window.__pmTester.session.getState().cfg);
  check(cfg2 && Object.values(cfg2.invert).every((v) => v === true), "the sim device config survives a reload (stored on the 'device')");

  // ---- full page and fold
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(dir, `00-page-${width}.png`), fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300); // let the page settle after the full-page capture resized the viewport
  await page.screenshot({ path: join(dir, `00-fold-${width}.png`) });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 0, `no horizontal overflow at ${width}x${height} (${overflow}px)`);
  await ctx.close();
}
await browser.close();
check(consoleErrors === 0, `console errors: ${consoleErrors}`);
console.log(`\n${failures ? `${failures} check(s) FAILED` : "all checks passed"}`);
process.exit(failures ? 1 : 0);
