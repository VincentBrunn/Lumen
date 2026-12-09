// Quick look at the tester page: full-page screenshot per theme plus console errors.
// Usage (server on 5300): node ui/tester/qa/look.mjs <outDir> [width] [height]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const out = process.argv[2] ?? "docs/bench/shots/look";
const width = Number(process.argv[3] ?? 1440);
const height = Number(process.argv[4] ?? 900);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
let errors = 0;
for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") {
      if (m.type() === "error") errors++;
      console.log(`[${theme}] console.${m.type()}: ${m.text()}`);
    }
  });
  page.on("pageerror", (e) => {
    errors++;
    console.log(`[${theme}] pageerror: ${e.message}`);
  });
  await page.goto("http://localhost:5300/");
  await page.waitForSelector('[data-link="open"]', { timeout: 10000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/page-${theme}-${width}.png`, fullPage: true });
  await page.screenshot({ path: `${out}/fold-${theme}-${width}.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(`[${theme}] horizontal overflow: ${overflow}px`);
  await ctx.close();
}
await browser.close();
console.log(`console errors: ${errors}`);
process.exit(errors ? 1 : 0);
