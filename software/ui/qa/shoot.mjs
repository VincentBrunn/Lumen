// Screenshot every screen + state of a concept, plus CVD/greyscale variants, contrast audit (axe) and console errors.
// Usage: node ui/qa/shoot.mjs --slug 01-clinical --url http://localhost:5101/ [--states live-refining,results-cell] [--fps]
//        node ui/qa/shoot.mjs --slug app --url http://localhost:5200/ --theme light|dark|both [--out docs/app/shots]
// A state name ending in "+presenter" also turns on the app's Presenter mode.
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]] : acc), []),
);
if (!args.slug || !args.url) {
  console.error("need --slug and --url");
  process.exit(1);
}
const THEMES = args.theme === "both" ? ["dark", "light"] : args.theme ? [String(args.theme)] : [null];
const baseOut = args.out ? resolve(root, String(args.out)) : join(root, "docs/ui-concepts", args.slug, "shots");

const VARIANT_STATES = ["live-refining", "results-adaptive"];
const SMALL_STATES = ["setup-demo", "live-refining", "results-adaptive", "trials-detection"];

const browser = await chromium.launch(args.fps ? { channel: "chrome", headless: false } : {});
let theme = null;
let outDir = baseOut;
let report;

async function openAt(size) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  if (theme) await ctx.addInitScript((t) => localStorage.setItem("pm-theme", t), theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(args.url + "#/connect");
  await page.waitForFunction(() => !!window.__pm, null, { timeout: 20000 });
  return { ctx, page, errors };
}

async function setState(page, name) {
  const presenter = name.endsWith("+presenter");
  const base = name.replace(/\+presenter$/, "");
  await page.evaluate((p) => window.__pmPrefs?.getState().setPresenter(p), presenter);
  await page.evaluate((n) => window.__pm.setState(n), base);
  await page.waitForTimeout(900);
}

const { ctx: c0, page: p0 } = await openAt({ width: 1920, height: 1080 });
const allStates = await p0.evaluate(() => window.__pm.states);
await c0.close();
const states = args.states ? String(args.states).split(",") : [...allStates, ...(args.slug === "app" ? ["live-refining+presenter", "live-complete+presenter"] : [])];

for (theme of THEMES) {
outDir = theme ? join(baseOut, theme) : baseOut;
mkdirSync(outDir, { recursive: true });
report = { slug: args.slug, theme, url: args.url, at: new Date().toISOString(), states: {} };
for (const name of states) {
  const { ctx, page, errors } = await openAt({ width: 1920, height: 1080 });
  const entry = (report.states[name] = { errors: [], axe: [], overflow: null });
  try {
    await setState(page, name);
    await page.screenshot({ path: join(outDir, `${name}.png`) });
    entry.overflow = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > window.innerWidth,
      y: document.documentElement.scrollHeight > window.innerHeight,
    }));
    const axe = await new AxeBuilder({ page }).withRules(["color-contrast", "button-name", "label", "image-alt", "aria-allowed-attr"]).analyze();
    entry.axe = axe.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.failureSummary?.split("\n").slice(0, 2).join(" ") + " @ " + n.target.join(" ")) }));
    if (VARIANT_STATES.includes(name)) {
      const cdp = await ctx.newCDPSession(page);
      for (const v of ["deuteranopia", "protanopia", "achromatopsia"]) {
        await cdp.send("Emulation.setEmulatedVisionDeficiency", { type: v });
        await page.screenshot({ path: join(outDir, `${name}@${v}.png`) });
      }
      await cdp.send("Emulation.setEmulatedVisionDeficiency", { type: "none" });
    }
    if (args.fps && name.startsWith("live-")) {
      entry.fps = await page.evaluate(
        () =>
          new Promise((res) => {
            let n = 0;
            const t0 = performance.now();
            const tick = () => (performance.now() - t0 < 2000 ? (n++, requestAnimationFrame(tick)) : res(Math.round(n / 2)));
            requestAnimationFrame(tick);
          }),
      );
    }
  } catch (e) {
    entry.errors.push("SCRIPT: " + String(e));
  }
  entry.errors.push(...errors);
  await ctx.close();
  const ax = entry.axe.map((v) => `${v.id}×${v.n}`).join(" ");
  console.log(`${theme ? theme.padEnd(6) : ""}${name.padEnd(26)} errors:${entry.errors.length} overflow:${JSON.stringify(entry.overflow)} axe:[${ax}]${entry.fps ? " fps:" + entry.fps : ""}`);
}

if (!args.states) {
  for (const name of SMALL_STATES) {
    const { ctx, page } = await openAt({ width: 1440, height: 900 });
    await setState(page, name);
    await page.screenshot({ path: join(outDir, `${name}@1440.png`) });
    await ctx.close();
  }
}

// A partial run (--states) merges into the existing report instead of replacing it.
const reportPath = join(outDir, "report.json");
if (args.states && existsSync(reportPath)) {
  const prev = JSON.parse(readFileSync(reportPath, "utf8"));
  report.states = { ...prev.states, ...report.states };
}
writeFileSync(reportPath, JSON.stringify(report, null, 1));
console.log("shots in", outDir);
}
await browser.close();
