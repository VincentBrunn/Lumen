// Dev check: watch the three camera moments with transitions on (webdriver flag hidden).
import { chromium } from "playwright";
const out = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
await p.goto("http://localhost:5105/#/connect");
await p.waitForFunction(() => !!window.__pm);
await p.evaluate(() => window.__pm.setState("live-idle"));
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/m0-establish.png` });
await p.evaluate(() => { const a = window.__pm.app.getState(); a.setSettings({ playbackSpeed: 5 }); void a.startScan(); });
for (const t of [700, 1500, 3500]) {
  await p.waitForTimeout(t === 700 ? 700 : t === 1500 ? 800 : 2000);
  await p.screenshot({ path: `${out}/m1-dolly-${t}.png` });
}
await p.waitForFunction(() => window.__pm.app.getState().scan.phase === "refining", null, { timeout: 60000 });
await p.waitForTimeout(700);
await p.screenshot({ path: `${out}/m3-orbit-mid.png` });
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/m3-orbit-end.png` });
await b.close();
