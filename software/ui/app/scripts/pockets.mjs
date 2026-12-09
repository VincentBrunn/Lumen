// Dev check: Results with the pocket overlay on (PocketLabels + map pockets).
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
await p.goto("http://localhost:5105/#/connect");
await p.waitForFunction(() => !!window.__pm);
await p.evaluate(() => window.__pm.setState("results-adaptive"));
await p.evaluate(() => window.__pm.app.getState().setSettings({ showPockets: true }));
await p.waitForTimeout(2500);
await p.screenshot({ path: process.argv[2] });
await b.close();
