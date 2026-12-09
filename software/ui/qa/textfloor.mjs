// Text-size floor (app-feel rule 1): list visible text below a minimum size, per demo state, at 1920×1080.
// Usage: node ui/qa/textfloor.mjs [url] [minPx=18]
import { chromium } from "playwright";
const url = process.argv[2] ?? "http://localhost:5200/";
const min = Number(process.argv[3] ?? 18);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
await page.goto(url + "#/connect");
await page.waitForFunction(() => !!window.__pm);
const states = await page.evaluate(() => window.__pm.states);
let bad = 0;
for (const st of states) {
  await page.evaluate((n) => window.__pm.setState(n), st);
  await page.waitForTimeout(500);
  const small = await page.evaluate((min) => {
    const out = new Map();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.textContent.trim();
      const el = n.parentElement;
      if (!t || !el) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.opacity === "0" || r.bottom < 0 || r.top > innerHeight) continue;
      const fs = parseFloat(cs.fontSize);
      if (fs < min - 0.01) out.set(`${fs}px "${t.slice(0, 40)}"`, 1);
    }
    return [...out.keys()];
  }, min);
  if (small.length) {
    bad++;
    console.log(st.padEnd(22), small.slice(0, 6).join(" | "));
  }
}
console.log(bad ? `${bad} states with text under ${min}px` : `all ${states.length} states: no text under ${min}px`);
await b.close();
