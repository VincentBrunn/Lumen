// Records the app's Live screen for shot 7: Presenter mode, dark theme, adaptive demo scan at 5x.
//   node blender/scripts/record_app.mjs [--url http://localhost:5200/] [--seconds 26]
// Writes blender/out/app/live.webm and live.json (trim offset). Needs `npm run app` running.
import { chromium } from "playwright";
import { mkdirSync, renameSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../out/app");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const url = arg("url", "http://localhost:5200/");
const seconds = Number(arg("seconds", 26));
const speed = Number(arg("speed", 5));
const theme = arg("theme", "dark");          // dark | light
const name = arg("name", theme === "dark" ? "live" : "live_" + theme);
mkdirSync(out, { recursive: true });
const tmp = join(out, "tmp");
if (existsSync(tmp)) rmSync(tmp, { recursive: true });

const size = { width: 1920, height: 1080 };
const browser = await chromium.launch({ headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, reducedMotion: "no-preference", recordVideo: { dir: tmp, size } });
await ctx.addInitScript((t) => { localStorage.setItem("pm-theme", t); window.__pmQuiet = true; }, theme);
const t0 = Date.now();
const page = await ctx.newPage();
await page.goto(url, { waitUntil: "networkidle" });
await page.waitForFunction(() => !!window.__pm, null, { timeout: 20000 });
await page.evaluate(() => window.__pmPrefs?.getState().setPresenter(true));
await page.evaluate(() => window.__pm.setState("live-coarse"));
await page.evaluate((v) => window.__pm.app.getState().setPlaybackSpeed(v), speed);
await page.mouse.move(1900, 1070);
const tStart = (Date.now() - t0) / 1000;
const log = [];
for (let s = 0; s < seconds; s += 2) {
  await page.waitForTimeout(2000);
  log.push(await page.evaluate(() => { const st = window.__pm.app.getState(); return { presses: st.scan.presses.length, phase: st.scan.phase ?? st.scan.status ?? null }; }));
}
const video = page.video();
await ctx.close();
const path = await video.path();
renameSync(path, join(out, name + ".webm"));
rmSync(tmp, { recursive: true, force: true });
writeFileSync(join(out, name + ".json"), JSON.stringify({ url, speed, seconds, theme, trimStart_s: +tStart.toFixed(2), log }, null, 1));
await browser.close();
console.log("saved", join(out, name + ".webm"), "trim", tStart.toFixed(2), JSON.stringify(log));
