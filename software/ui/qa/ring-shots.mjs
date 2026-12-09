// Screens for the test ring (simulator): setup, live mid-ring, results. Usage: npm run app, then node ui/qa/ring-shots.mjs <outdir>
import { chromium } from "playwright";
const out = process.argv[2] ?? ".";
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const theme of ["dark", "light"]) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript((t) => localStorage.setItem("pm-theme", t), theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:5200/#/connect");
  await page.waitForFunction(() => !!window.__pm, null, { timeout: 20000 });
  await page.evaluate(async () => {
    const a = window.__pm.app.getState();
    await a.connect();
    await a.home();
    a.setPreset("ring");
    a.setPlaybackSpeed(20);
  });
  await page.goto("http://localhost:5200/#/setup");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/ring-setup-${theme}.png` });
  await page.getByRole("button", { name: /Start test ring/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/ring-dialog-${theme}.png` });
  await page.getByRole("button", { name: /^Start scan$/ }).click();
  await page.waitForFunction(() => window.__pm.app.getState().scan.presses.length >= 16, null, { timeout: 60000 });
  await page.screenshot({ path: `${out}/ring-live-${theme}.png` });
  await page.waitForFunction(() => window.__pm.app.getState().scan.phase === "complete", null, { timeout: 90000 });
  await page.goto("http://localhost:5200/#/results");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/ring-results-${theme}.png` });
  console.log(theme, "presses", await page.evaluate(() => window.__pm.app.getState().scan.presses.length), "errors", errors);
  await ctx.close();
}
await browser.close();
