// End-to-end tests of the bench tester on the simulated board (task 03a, node T3c).
// Run from the repo root: `npm run e2e -w @pm/tester` (starts the tester on 5300 unless one is already running,
// and stops it afterwards). Every test runs twice, once per theme, and fails on any console error.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  outputDir: "../../test-results/tester-e2e",
  timeout: 120_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  // Each page runs its own simulated board in real time on dev-mode React. One page at a time: with two or more,
  // a laptop that is busy elsewhere (or on battery) starved the pages and the simulated clocks stalled. PW_WORKERS
  // overrides for a quick run on an idle machine.
  workers: Number(process.env.PW_WORKERS ?? 1),
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5300/",
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
  webServer: {
    command: "npx vite --port 5300 --strictPort",
    url: "http://localhost:5300/",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
