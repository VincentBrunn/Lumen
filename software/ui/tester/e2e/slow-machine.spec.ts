// A busy laptop (screen recording, a projector, other apps): the page must not log errors when it renders slower
// than the 10 Hz io stream. Chrome's CPU throttling makes the page 8× slower for 25 s. Before T3c the load-cell
// card set state on every sample from an effect and React logged "Maximum update depth exceeded" here.
import { test } from "./bench";

test("no console errors with the CPU 8× slower, a noisy load cell and the debug pins streaming", async ({ bench: b }) => {
  test.slow();
  await b.setFault("force", "noisy");
  await b.click("debug-toggle");
  const cdp = await b.page.context().newCDPSession(b.page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
  await b.page.waitForTimeout(25_000);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await b.settle();
  // the console-error check runs when the test ends (bench.ts)
});
