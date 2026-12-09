// Mid-scan theme switch check: start a real-time scan, press T twice, check the scan keeps going and nothing errors.
// Usage: node ui/qa/theme-switch.mjs [url] [screenshot.png]
import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto((process.argv[2] ?? "http://localhost:5200/") + "#/live");
await page.waitForFunction(() => !!window.__pm);
const vars = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return ["--chakra-colors-raised-hi", "--chakra-colors-on-ink", "--chakra-colors-ink", "--chakra-colors-scrim"].map((v) => v + "=" + cs.getPropertyValue(v)); });
console.log(vars.join("  "));
await page.evaluate(() => window.__pm.setState("live-coarse"));
await page.waitForTimeout(800);
const before = await page.evaluate(() => [document.documentElement.className, window.__pm.app.getState().scan.presses.length]);
console.log("before", before);
const n0 = await page.evaluate(() => document.querySelector('[role="toolbar"]') ? 1 : 0);
await page.keyboard.press("t");
await page.waitForTimeout(1500);
const mid = await page.evaluate(() => document.documentElement.className);
await page.keyboard.press("t");
await page.waitForTimeout(1500);
const after = await page.evaluate(() => document.documentElement.className);
const n1 = await page.evaluate(() => window.__pm.app.getState().scan.presses.length);
console.log("classes", mid, "->", after, "| presses", before[1], "->", n1, "| phase", await page.evaluate(() => window.__pm.app.getState().scan.phase), "| errors", errors);
if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
await b.close();
