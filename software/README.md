# Software

An npm workspace (Node ≥ 20) with the Lumen app, the shared core it runs on, a bench tester and the simulated validation study.

```bash
cd software
npm install
npm run app        # the app, http://localhost:5200
npm test           # core tests (vitest)
npm run typecheck
```

The hosted build is at <https://vincentbrunn.github.io/Lumen/app/>. It opens on a **simulator** with the same data interface as the machine, so every screen works without hardware: on the *Device* tab press **Connect** and **Home all**, then start a scan from *Scan setup*.

## Layout

| Path | Holds |
|---|---|
| `ui/core` | Everything that isn't a screen: phantom simulator, raster and adaptive planners, stiffness fit, normalisation, clustering into findings, detection scoring, the run store, and the two data sources (simulator, Bluetooth) |
| `ui/app` | **The app** (React, Chakra UI, react-three-fiber). Tabs: Device, Demo, Scan setup, Live scan, Results, Trials, Settings |
| `ui/core/study` | Harness, analysis and report generator for the simulated study |
| `ui/tester` | Bench tester: one page with a card per part, running on a simulated board with injectable faults |
| `ui/qa` | Playwright scripts: screenshots of every state, contrast audit, colour-vision checks |
| `firmware/` | PlatformIO bench firmware with host-side tests. Not the firmware the machine runs: see [`/firmware`](../firmware/) |
| `blender/` | The launch film pipeline: Fusion mesh export, scene build, animation, render, edit |
| `docs/` | Design documents (below) |
| `scripts/` | `build-lumen.sh` builds the app into `/docs/app`; `open-lumen.sh` serves that build on localhost and opens Chrome |

## How a scan works

1. **Plan.** The browser plans; the ESP32 only executes moves and presses. A raster presses every 5 mm × 5° cell. The adaptive planner presses one point per 10 mm × 15° cell, then refines to 5 mm × 5° only the cells whose relative stiffness leaves the normal band, plus a one-cell margin.
2. **Press.** Move to (x, θ), always approaching from the same direction. Tare. Advance the tip until contact (0.05 N). Press to 4 mm past contact or 4 N, whichever comes first. Retract.
3. **Fit.** Stiffness k is the least-squares slope of force against depth from 1 to 3 mm past contact.
4. **Normalise.** k_rel = k ÷ the median k of the presses classed normal in the run (iterated). Stiffer at k_rel ≥ 1.5, softer at k_rel ≤ 0.7.
5. **Cluster.** Adjacent flagged cells become findings, "stiffer than normal" or "softer than normal", each with a location.

Wording is deliberate: findings are relative to normal wall, never "tumour detected", never pass/fail. This is a student prototype, not a medical device.

## Design documents

| Document | Covers |
|---|---|
| [`docs/data-model.md`](docs/data-model.md) | Coordinates, grid, press record, stiffness metric, simulated phantom, the DataSource interface |
| [`docs/ui-brief.md`](docs/ui-brief.md) | What each screen must do, content rules, lecture-hall constraints |
| [`docs/app/design.md`](docs/app/design.md), [`app-feel.md`](docs/app/app-feel.md), [`qa.md`](docs/app/qa.md) | Visual design, interaction rules, QA log |
| [`docs/decisions.md`](docs/decisions.md) | Decision log, newest first: what was chosen, why, and what was considered |
| [`docs/study/REPORT.md`](docs/study/REPORT.md) | The simulated study: 18,068 paired scans, every number traceable to `docs/study/data/` |
| [`docs/study/core-findings.md`](docs/study/core-findings.md) | Defects and limits the study's property tests found in the core |
| [`docs/bench/`](docs/bench/) | Bench tester protocol, bring-up guide, pin map, firmware safety rules |

## The simulated study

```bash
npm run study -w @pm/core           # re-run the sweep (writes docs/study/data/*.csv)
npm run study:report -w @pm/core    # analysis, figures and REPORT.md from the data
```

The sweep is seeded and reproducible; the SVG figures are byte-identical on re-run, and a trace check fails the build if any number in the report cannot be found in the data. All of it is simulation: it tests the planner and the analysis, not the device. Hardware results are in the [final report](../report/final-report.pdf).

## Bluetooth

The app talks to the machine over Web Bluetooth (Nordic UART Service, device name `PalpMapper`), which needs Chrome or Edge on a secure origin: `https://` or `localhost`. The protocol is in `ui/core/src/datasource/ble.ts` and the header of [`firmware/ble_full/ble_full.ino`](../firmware/ble_full/ble_full.ino).
