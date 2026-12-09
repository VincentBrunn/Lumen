// T3b gate: the Diagnose panel of every card with each matching fault injected on the simulated board, Debug mode
// (pin view, 1 Hz pulse on the allowed outputs only, refusals, Stop all), the Flash firmware dialog (esp-web-tools
// loaded, manifest and parts served and matching firmware/image) and the rotation words (end view, rename).
// Fails (exit 1) on any failed check or console error. Writes screenshots to <out>/<theme>/.
//
// Usage (tester running on 5300, `npm run tester`):
//   node ui/tester/qa/diagnose.mjs [outDir=docs/bench/shots] [--theme light|dark|both]
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const out = args[0] && !args[0].startsWith("--") ? args[0] : "docs/bench/shots";
const themes = opt("theme", "both") === "both" ? ["light", "dark"] : [opt("theme")];
const PAGE = "http://localhost:5300/";
const IMAGE_DIR = fileURLToPath(new URL("../../../firmware/image/", import.meta.url));
const EWT_DIST = fileURLToPath(new URL("../../../node_modules/esp-web-tools/dist/", import.meta.url));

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
  console.log(`\n== ${theme}`);
  const dir = join(out, theme);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, reducedMotion: "reduce" });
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
  await page.goto(PAGE);
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  await page.waitForTimeout(600);

  const click = (tid) => page.getByTestId(tid).click();
  const card = (id) => page.getByTestId(`card-${id}`);
  const fault = (part, kind) =>
    page.evaluate(([p, k]) => window.__pmTester.session.getState().board.setFault(p, k), [part, kind]);
  const clearFaults = () => page.evaluate(() => window.__pmTester.session.getState().board.clearFaults());
  const verdict = (id, v) => page.evaluate(([i, x]) => window.__pmTester.findings.getState().setVerdict(i, x), [id, v]);
  const hands = (h) => page.evaluate((x) => window.__pmTester.session.getState().board.setHand(x), h);
  const waitResult = async (id, timeout = 20000) => {
    await page.waitForFunction(
      (i) => {
        const el = document.querySelector(`[data-testid="result-${i}"]`);
        return el && el.getAttribute("data-tone") !== "busy";
      },
      id,
      { timeout },
    );
    return page.getByTestId(`result-${id}`).innerText();
  };
  /** Wait for two fresh io samples, so the panel has seen the current state. */
  const settle = async () => {
    const t0 = await page.evaluate(() => window.__pmTester.session.getState().io?.t ?? 0);
    await page.waitForFunction((t) => (window.__pmTester.session.getState().io?.t ?? 0) > t + 150, t0, { timeout: 5000 });
  };
  const diag = (id) => page.getByTestId(`diagnose-${id}`);
  /** Element screenshot without the sticky top bar painted over a tall element. */
  const elShot = async (loc, file) => {
    await page.evaluate(() => document.querySelector("header").style.setProperty("position", "static"));
    await loc.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(120);
    const box = await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    });
    await page.screenshot({ path: join(dir, file), fullPage: true, clip: box });
    await page.evaluate(() => document.querySelector("header").style.removeProperty("position"));
  };
  const shot = async (id, name) => {
    await elShot(card(id), `diag-${String(N[id]).padStart(2, "0")}-${id}-${name}.png`);
  };
  const N = { board: 1, enable: 3, adv: 4, rot: 5, servo: 6, advHome: 7, rotHome: 8, force: 9, depth: 10 };

  /**
   * One Diagnose case: inject the fault, exercise the card, give "No response", pick the observation (motors),
   * check the first cause and the ruled-out list, take a shot, then undo.
   */
  async function diagCase({ id, part = id, kind, exercise, obs, simHint = true, top, ruledOut = [], help, name }) {
    if (kind) await fault(part, kind);
    if (exercise) await exercise();
    await settle();
    await click(`verdict-${id}-dead`);
    await diag(id).waitFor({ timeout: 3000 });
    if (["enable", "adv", "rot"].includes(id)) {
      // A4988: a motor plugged or unplugged with 12 V on can destroy the driver. The note says so, and every step
      // that has the person plug, unplug, re-seat or fit something on the driver side says to switch 12 V off.
      const note = page.getByTestId(`diagnose-note-${id}`);
      check((await note.count()) === 1 && (await note.innerText()).includes("Switch the 12 V supply off"), `${id}: the 12 V off note is shown`);
      const risky = await diag(id)
        .locator("[data-cause]")
        .evaluateAll((els) => els.map((e) => e.innerText).filter((t) => /unplug (the|that)|re-seat|fit the jumper|swap/i.test(t)));
      check(risky.length > 0 && risky.every((t) => /12 V (supply )?off/.test(t)), `${id}: every plug/unplug step says 12 V off first (${risky.length} steps)`);
    }
    if (obs) {
      const btn = page.getByTestId(`diag-obs-${id}-${obs}`);
      if (simHint) {
        const hint = page.getByTestId(`diag-sim-${id}`);
        const hintText = (await hint.count()) ? await hint.innerText() : "";
        const label = await btn.innerText();
        check(hintText.includes(label), `${id}/${kind}: the simulated bench says “${label}” (${hintText || "no hint"})`);
      }
      // the last observation is remembered with the card; pick this one unless it already is
      if ((await btn.getAttribute("aria-checked")) !== "true") await btn.click();
    }
    await settle();
    const got = await diag(id).getAttribute("data-top");
    const outList = ((await diag(id).getAttribute("data-ruled-out")) || "").split(",").filter(Boolean);
    check(got === top, `${id}/${kind ?? "none"}: first cause is ${top} (got ${got}; order ${await diag(id).getAttribute("data-order")})`);
    for (const r of ruledOut) check(outList.includes(r), `${id}/${kind ?? "none"}: ${r} ruled out (${outList.join(",") || "none"})`);
    if (help) await help();
    await shot(id, name ?? kind ?? "none");
    await verdict(id, null);
    check((await diag(id).count()) === 0, `${id}: the panel closes when the verdict is cleared`);
    await clearFaults();
  }

  // ---------------------------------------------------------------- Diagnose panels
  console.log("diagnose");
  // A panel only for "No response": OK and Reversed show none.
  await click("verdict-adv-ok");
  check((await diag("adv").count()) === 0, "adv: no Diagnose panel for OK");
  await click("verdict-adv-reversed");
  check((await diag("adv").count()) === 0, "adv: no Diagnose panel for Reversed");
  await verdict("adv", null);

  await diagCase({
    id: "board",
    kind: "dead",
    exercise: async () => {
      await click("board-identify");
      await waitResult("board");
    },
    top: "led",
    ruledOut: ["link", "firmware"],
  });

  const energise = async () => {
    await click("enable-on");
    await waitResult("enable");
  };
  const release = async () => {
    await page.evaluate(() => window.__pmTester.session.getState().board.request("bench.enable", { on: false }));
  };
  await diagCase({ id: "enable", kind: "dead", exercise: energise, obs: "neither", simHint: false, top: "vmot", help: release });
  // "one locks" points at that driver or motor, not the shared supply
  await diagCase({ id: "enable", kind: null, name: "one-locks", obs: "one", simHint: false, top: "rstSlp" });

  for (const [id, words] of [
    ["adv", "adv-toward"],
    ["rot", "rot-plus"],
  ]) {
    const move = async () => {
      await click(words);
      await waitResult(id);
      await page.waitForTimeout(250);
    };
    await diagCase({ id, kind: "dead", exercise: move, obs: "free", top: "unplugged" });
    await diagCase({ id, kind: "splitCoil", exercise: move, obs: "buzz", top: "splitCoil" });
    // with card 3 OK the driver is ruled out
    await verdict("enable", "ok");
    await diagCase({ id, kind: "dead", name: "dead-enable-ok", exercise: move, obs: "free", top: "unplugged", ruledOut: ["notEnergised"] });
    await verdict("enable", null);
    // a STEP wire fault is not simulated; the person's "held firm" puts it first, "motor turned" the coupling
    await diagCase({ id, kind: null, name: "held", obs: "held", simHint: false, top: "stepSignal" });
    await diagCase({ id, kind: null, name: "spun", obs: "spun", simHint: false, top: "coupling" });
    await release();
  }

  const attach = async () => {
    if (await page.evaluate(() => window.__pmTester.session.getState().io?.servo.on)) return;
    await click("servo-attach");
    await click("confirm-dialog-ok");
    await waitResult("servo");
  };
  await diagCase({
    id: "servo",
    kind: null,
    name: "not-attached",
    exercise: async () => {
      await page.evaluate(() => window.__pmTester.session.getState().board.request("bench.servo.release"));
    },
    top: "notAttached",
  });
  await diagCase({
    id: "servo",
    kind: "dead",
    exercise: async () => {
      await attach();
      await page.getByTestId("card-servo").getByText("5°", { exact: true }).click();
      await click("servo-out");
      await waitResult("servo");
    },
    obs: "silent",
    top: "power",
    ruledOut: ["notAttached"],
  });
  await page.evaluate(() => window.__pmTester.session.getState().board.request("bench.servo.release"));

  await diagCase({ id: "advHome", kind: "dead", top: "shortLow", ruledOut: ["broken", "carriageOn"] });
  await diagCase({ id: "advHome", kind: "stuck", top: "broken", ruledOut: ["shortLow"] });
  await diagCase({ id: "rotHome", kind: "dead", top: "unpowered", ruledOut: ["doOpen"] });
  await diagCase({ id: "rotHome", kind: "stuck", top: "doOpen", ruledOut: ["unpowered"] });
  check((await page.getByTestId("card-rotHome").innerText()).length > 0, "rotHome rendered");

  await diagCase({ id: "force", kind: "dead", top: "unloaded", ruledOut: ["notReady", "railed"] });
  await diagCase({
    id: "force",
    kind: "notReady",
    exercise: () => page.waitForFunction(() => window.__pmTester.session.getState().partCodes.force === "hx711_not_ready", null, { timeout: 3000 }),
    top: "notReady",
  });
  await page.waitForFunction(() => !window.__pmTester.session.getState().partCodes.force, null, { timeout: 3000 });
  await diagCase({ id: "force", kind: "railed", top: "railed", ruledOut: ["notReady"] });
  await diagCase({ id: "force", kind: "noisy", exercise: () => page.waitForTimeout(800), top: "noisy", ruledOut: ["notReady", "railed"] });

  await diagCase({ id: "depth", kind: "dead", top: "slips", ruledOut: ["missing", "busStuck", "magnet"] });
  await diagCase({
    id: "depth",
    kind: "missing",
    exercise: () => page.waitForFunction(() => window.__pmTester.session.getState().partCodes.depth === "as5600_missing", null, { timeout: 3000 }),
    top: "missing",
    help: async () => {
      await diag("depth").locator('[data-cause="missing"]').getByTestId("diag-help-depth").click();
      const r = await waitResult("depth");
      check(/nothing at 0x36|found nothing/i.test(r), `depth/missing: the I²C scan button reports no AS5600 (“${r}”)`);
    },
  });
  await page.waitForFunction(() => !window.__pmTester.session.getState().partCodes.depth, null, { timeout: 3000 });
  await diagCase({
    id: "depth",
    kind: "busStuck",
    exercise: () => page.waitForFunction(() => window.__pmTester.session.getState().partCodes.depth === "i2c_bus", null, { timeout: 3000 }),
    top: "busStuck",
  });
  await page.waitForFunction(() => !window.__pmTester.session.getState().partCodes.depth, null, { timeout: 3000 });
  await diagCase({ id: "depth", kind: "noMagnet", top: "magnet", ruledOut: ["missing"] });

  // ---------------------------------------------------------------- Debug mode
  console.log("debug mode");
  check((await page.getByTestId("debug-panel").count()) === 0, "debug mode is off by default (no pin panel)");
  // reached from a Diagnose step: advHome "shorted low" offers GPIO14
  await fault("advHome", "dead");
  await settle();
  await click("verdict-advHome-dead");
  await diag("advHome").waitFor();
  await diag("advHome").locator('[data-cause="shortLow"]').getByTestId("diag-help-advHome").click();
  await page.getByTestId("debug-panel").waitFor({ timeout: 3000 });
  check(await page.evaluate(() => window.__pmTester.session.getState().board.firmware.debugState.debugOn), "Diagnose → debug: the board's debug mode is on");
  check((await page.getByTestId("pin-14").getAttribute("data-focus")) === "true", "Diagnose → debug: GPIO14 row is marked");
  await verdict("advHome", null);
  await clearFaults();
  const rows = await page.getByTestId("pin-table").locator("tbody tr").evaluateAll((trs) => trs.map((t) => t.getAttribute("data-testid")));
  check(rows.length === 12, `pin view has exactly the 12 assigned pins (${rows.join(" ")})`);
  for (const g of [0, 3, 19, 20, 43, 44, 45, 46]) check(!rows.includes(`pin-${g}`), `GPIO${g} (strapping/USB/UART) not shown`);
  await page.waitForFunction(() => document.querySelector('[data-testid="pin-14"]')?.getAttribute("data-level") !== "", null, { timeout: 3000 });
  const pulseBtns = await page.locator('[data-testid^="pulse-"]').evaluateAll((b) => b.map((x) => x.getAttribute("data-testid")).sort());
  check(JSON.stringify(pulseBtns) === JSON.stringify(["pulse-13", "pulse-15", "pulse-4", "pulse-5", "pulse-6", "pulse-7"]), `pulse only on 4, 5, 6, 7, 15, 13 (${pulseBtns.join(" ")})`);
  // a live input level
  await hands({ advSwitch: true });
  await settle();
  check((await page.getByTestId("pin-14").getAttribute("data-level")) === "1", "GPIO14 reads High while the lever is held");
  await hands({ advSwitch: false });
  await settle();
  check((await page.getByTestId("pin-14").getAttribute("data-level")) === "0", "GPIO14 reads Low when let go");
  // HX711 DOUT: a working HX711 reads High between samples (the board reads each one within a pass), as on the bench
  check((await page.getByTestId("pin-12").getAttribute("data-level")) === "1", "GPIO12 (HX711 DOUT) reads High with a working HX711");
  check((await page.getByTestId("pin-12").innerText()).includes("High nearly all the time, even on a working HX711"), "GPIO12 row says High is normal for a working HX711");
  // refused while the motors are energised
  await energise();
  await click("pulse-5");
  await page.getByTestId("debug-msg").waitFor();
  check((await page.getByTestId("debug-msg").getAttribute("data-tone")) === "error" && /release/i.test(await page.getByTestId("debug-msg").innerText()), "pulse refused while the motors are energised, says to release");
  await elShot(page.getByTestId("debug-panel"), "debug-01-refused.png");
  await click("debug-release");
  await page.waitForFunction(() => window.__pmTester.session.getState().io?.en === false, null, { timeout: 3000 });
  await click("pulse-5");
  await page.getByTestId("pulse-stop-5").waitFor({ timeout: 3000 });
  const levels = new Set();
  for (let i = 0; i < 14; i++) {
    levels.add(await page.getByTestId("pin-5").getAttribute("data-level"));
    await page.waitForTimeout(200);
  }
  check(levels.has("0") && levels.has("1"), `GPIO5 toggles while pulsed (${[...levels].join(",")})`);
  check(await page.getByTestId("pulse-4").isDisabled(), "one pin at a time: other pulse buttons are disabled");
  await elShot(page.getByTestId("debug-panel"), "debug-02-pulsing.png");
  await click("pulse-stop-5");
  await page.getByTestId("pulse-5").waitFor({ timeout: 3000 });
  check((await page.evaluate(() => window.__pmTester.session.getState().io?.pulse)) === undefined, "Stop pulse ends it");
  // Stop all (Esc) ends a pulse too
  await click("pulse-4");
  await page.getByTestId("pulse-stop-4").waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await page.getByTestId("pulse-4").waitFor({ timeout: 3000 });
  check((await page.evaluate(() => window.__pmTester.session.getState().io?.pulse)) === undefined, "Esc (Stop all) ends a pulse");
  // turning debug off
  await click("debug-toggle");
  await page.waitForFunction(() => !document.querySelector('[data-testid="debug-panel"]'), null, { timeout: 3000 });
  check(!(await page.evaluate(() => window.__pmTester.session.getState().board.firmware.debugState.debugOn)), "Debug toggle off: the board's debug mode is off");
  // and on again from the top bar
  await click("debug-toggle");
  await page.getByTestId("debug-panel").waitFor({ timeout: 3000 });
  check(await page.evaluate(() => window.__pmTester.session.getState().board.firmware.debugState.debugOn), "Debug toggle on: the board's debug mode is on");
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(0, 0);
  await page.screenshot({ path: join(dir, "debug-00-fold.png") });

  // ---------------------------------------------------------------- simulated bench panel
  console.log("simulated bench");
  await click("sim-bench-toggle");
  await page.getByTestId("fault-adv").waitFor();
  await page.getByTestId("fault-adv").selectOption("splitCoil");
  check((await page.evaluate(() => window.__pmTester.session.getState().board.hardware.fault("adv"))) === "splitCoil", "the bench panel injects a fault");
  await page.waitForTimeout(300);
  await elShot(page.getByTestId("sim-bench"), "sim-bench.png");
  await page.getByTestId("fault-adv").selectOption("");
  check((await page.evaluate(() => window.__pmTester.session.getState().board.hardware.fault("adv"))) === null, "the bench panel clears a fault");
  await click("sim-bench-toggle");

  // ---------------------------------------------------------------- axe on the new panels
  await fault("servo", "dead");
  await click("verdict-servo-dead");
  await diag("servo").waitFor();
  const axe = await new AxeBuilder({ page }).include('[data-testid="debug-panel"]').include('[data-testid="diagnose-servo"]').include("header").analyze();
  check(axe.violations.length === 0, `axe: 0 violations in the debug panel, a Diagnose panel and the top bar (${axe.violations.map((v) => `${v.id}×${v.nodes.length}`).join(" ")})`);
  for (const v of axe.violations) for (const n of v.nodes.slice(0, 3)) console.log(`    ${v.id}: ${n.target.join(" ")} ${n.failureSummary?.split("\n")[1] ?? ""}`);
  await verdict("servo", null);
  await clearFaults();
  await click("debug-toggle");

  // ---------------------------------------------------------------- flash
  console.log("flash firmware");
  await click("flash-open");
  await page.getByTestId("flash-dialog").waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="flash-image"]')?.getAttribute("data-state") !== "loading", null, { timeout: 10000 });
  check((await page.getByTestId("flash-image").getAttribute("data-state")) === "ready", `flash: the image is ready (${await page.getByTestId("flash-image").innerText()})`);
  await page.getByTestId("flash-activate").waitFor({ timeout: 10000 });
  check(await page.evaluate(() => !!customElements.get("esp-web-install-button")), "flash: esp-web-tools is loaded (esp-web-install-button defined)");
  check(await page.evaluate(() => document.querySelector("esp-web-install-button")?.hasAttribute("install-supported")), "flash: esp-web-tools says this browser can flash (install-supported)");
  const manifest = JSON.parse(readFileSync(join(IMAGE_DIR, "manifest.json"), "utf8"));
  const served = await page.evaluate(async () => {
    const m = await (await fetch("/firmware/manifest.json")).json();
    const sizes = [];
    for (const p of m.builds[0].parts) sizes.push((await (await fetch(`/firmware/${p.path}`)).arrayBuffer()).byteLength);
    return { m, sizes };
  });
  check(JSON.stringify(served.m) === JSON.stringify(manifest), "flash: the served manifest is firmware/image/manifest.json");
  check(served.m.builds[0].chipFamily === "ESP32-S3", "flash: chip family ESP32-S3");
  served.m.builds[0].parts.forEach((p, i) =>
    check(served.sizes[i] === statSync(join(IMAGE_DIR, p.path)).size, `flash: ${p.path} served whole (${served.sizes[i]} bytes) at 0x${p.offset.toString(16)}`),
  );
  const parts = served.m.builds[0].parts;
  const nvsFree = parts.every((p, i) => p.offset + served.sizes[i] <= 0x9000 || p.offset >= 0xe000);
  check(nvsFree, "flash: no part writes the NVS partition 0x9000..0xE000");
  // Skipping NVS only helps if nothing erases the whole chip first. The firmware does not speak Improv Serial, and
  // for such a board esp-web-tools erases everything unless the manifest sets new_install_prompt_erase; then it asks
  // with an "Erase device" checkbox that starts unticked, and Next passes the box's state as the erase flag.
  check(served.m.new_install_prompt_erase === true, "flash: manifest sets new_install_prompt_erase (no forced full-chip erase)");
  const ewtDialog = readFileSync(join(EWT_DIST, "install-dialog.js"), "utf8");
  const ewtFlash = readFileSync(join(EWT_DIST, "flash.js"), "utf8");
  check(
    /if \(this\._manifest\.new_install_prompt_erase\) \{\s*this\._state = "ASK_ERASE";/.test(ewtDialog),
    "flash: installed esp-web-tools asks before erasing when new_install_prompt_erase is set",
  );
  // The method definitions (the first "_renderAskErase()" in the file is a call site).
  const askErase = ewtDialog.slice(ewtDialog.indexOf("_renderAskErase() {"), ewtDialog.indexOf("_renderInstall() {"));
  check(
    /<ew-checkbox(?![^>]*\bchecked)[^>]*>/.test(askErase) && askErase.includes("this._startInstall(checkbox.checked)"),
    "flash: its Erase device box starts unticked and Next installs with that box's value",
  );
  check(
    /if \(eraseFirst\) \{[\s\S]{0,400}?await esploader\.eraseFlash\(\)/.test(ewtFlash) && ewtFlash.split("eraseFlash(").length === 2,
    "flash: esp-web-tools erases the chip only when asked to (one eraseFlash call, inside if (eraseFirst))",
  );
  check(
    (await page.getByTestId("flash-erase-note").innerText()).includes("Leave “Erase device” unticked"),
    "flash: the dialog tells the person to leave Erase device unticked (stored settings survive)",
  );
  check((await page.getByTestId("flash-fallback").innerText()).includes("-t upload"), "flash: the fallback command is shown");
  await page.mouse.move(0, 0);
  await page.getByTestId("flash-dialog").screenshot({ path: join(dir, "flash-dialog.png") });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[data-testid="flash-dialog"]'), null, { timeout: 3000 });

  // ---------------------------------------------------------------- rotation words
  console.log("rotation words");
  await card("rot").scrollIntoViewIfNeeded();
  check(await page.getByTestId("rot-endview").locator('svg[role="img"]').isVisible(), "rotation: end-view diagram shown");
  check((await page.getByTestId("rot-words").innerText()).includes("top of shaft toward your right"), "rotation: default θ+ words in the end view");
  await click("rot-rename");
  await page.getByTestId("landmark-plus").fill("toward the motor bracket");
  await page.getByTestId("landmark-minus").fill("away from the motor bracket");
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForTimeout(200);
  check((await page.getByTestId("rot-plus").innerText()).includes("toward the motor bracket"), "rotation: renamed θ+ words on the button");
  check((await page.getByTestId("rot-words").innerText()).includes("away from the motor bracket"), "rotation: renamed θ− words in the end view");
  await page.reload();
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  check((await page.getByTestId("rot-plus").innerText()).includes("toward the motor bracket"), "rotation: renamed words survive a reload");
  await elShot(card("rot"), "rot-words-renamed.png");
  await click("settings");
  await page.getByRole("button", { name: "Back to the defaults" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  check((await page.getByTestId("rot-plus").innerText()).includes("top of shaft toward your right"), "rotation: back to the default words");

  // the top bar at 1440: no text is cut, from the spec's own example up to the longest summary
  // (every part of the summary inside the chip's visible lines, the firmware line at its full width)
  const topBarText = () =>
    page.evaluate(() => {
      const clamp = document.querySelector('[data-testid="summary"] > span').getBoundingClientRect();
      const parts = [...document.querySelectorAll('[data-testid="summary"] > span > span')].map((el) => el.getBoundingClientRect());
      const partsHidden = parts.filter((r) => r.bottom > clamp.bottom + 1 || r.right > clamp.right + 1 || r.left < clamp.left - 1).length;
      const fw = document.querySelector('[data-testid="fw-version"]');
      const header = document.querySelector("header").getBoundingClientRect();
      return {
        summary: document.querySelector('[data-testid="summary"]').innerText,
        parts: parts.length,
        partsHidden,
        fw: fw?.innerText ?? "",
        fwCut: !fw || fw.scrollWidth > fw.clientWidth + 0.5 || fw.getBoundingClientRect().bottom > header.bottom,
      };
    });
  const textCases = [
    ["the spec's example", (f) => (["board", "enable", "force"].forEach((i) => f.setVerdict(i, "ok")), f.setVerdict("adv", "reversed"), f.setVerdict("rot", "dead"))],
    ["plus one to re-test", (f) => f.fixApplied("servo", { key: "servo", value: true, at: new Date().toISOString() })],
    ["the longest", (f) => (f.setMeter("buck", "4.1"), ["advHome", "rotHome", "depth", "all"].forEach((i) => f.setVerdict(i, "ok")))],
  ];
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const [label, fn] of textCases) {
    await page.evaluate(`(${fn.toString()})(window.__pmTester.findings.getState())`);
    await page.waitForTimeout(200);
    const t = await topBarText();
    check(t.parts >= 3 && t.partsHidden === 0, `top bar at 1440, ${label}: the whole summary shows ("${t.summary}", ${t.parts} parts, ${t.partsHidden} hidden)`);
    check(!t.fwCut && t.fw.includes("firmware"), `top bar at 1440, ${label}: the firmware line is not cut ("${t.fw}")`);
  }
  check(
    (await topBarText()).summary === "11 of 11 checked · 1 reversed · 1 no response · 1 to re-test · 1 needs attention",
    "top bar: the longest case has all five kinds of status",
  );
  await page.waitForTimeout(200);
  const boxes = await page.evaluate(() =>
    [...document.querySelector("header").children].map((el) => {
      const r = el.getBoundingClientRect();
      return { l: r.left, r: r.right, w: r.width };
    }),
  );
  const overlaps = boxes.filter((b, i) => i > 0 && b.w > 0 && b.l < boxes[i - 1].r - 0.5 && boxes[i - 1].w > 0);
  check(overlaps.length === 0 && boxes.at(-1).r <= 1440, `top bar: no overlap with a long summary at 1440 (${await page.getByTestId("summary").innerText()})`);
  await page.screenshot({ path: join(dir, "topbar-long-summary.png"), clip: { x: 0, y: 0, width: 1440, height: 70 } });
  await page.evaluate(() => window.__pmTester.findings.getState().clearAll());

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 0, `no horizontal overflow at 1440 (${overflow}px)`);
  await ctx.close();
}
await browser.close();
check(consoleErrors === 0, `console errors: ${consoleErrors}`);
console.log(failures ? `\n${failures} check(s) FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
