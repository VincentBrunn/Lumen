<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/logo/lumen-lockup-reversed.svg">
    <img src="media/logo/lumen-lockup.svg" alt="lumen" width="300">
  </picture>
</p>

<p align="center"><b>An endoluminal palpation mapper.</b><br>
A three-axis robotic end effector that presses the wall of a lumen, measures force against depth, and stores a stiffness map.</p>

<p align="center">
  <a href="https://vincentbrunn.github.io/Lumen/">Website</a> ·
  <a href="https://vincentbrunn.github.io/Lumen/app/">Live app (simulator)</a> ·
  <a href="https://vincentbrunn.github.io/Lumen/wiring/">Wiring sheet</a> ·
  <a href="report/final-report.pdf">Report</a> ·
  <a href="report/final-presentation.pdf">Slides</a>
</p>

<p align="center"><img src="media/hardware-demo.gif" alt="The machine advancing the probe, pressing the dome tip out of the head, and scanning inside the phantom pipe" width="720"></p>

## What it is

The digital rectal exam is the only surveillance test that feels the rectal wall, and it is subjective and leaves no record. Lumen is a low-cost proof of concept for making that exam objective and recordable: a probe advances along and rotates about the lumen axis, a dome tip presses the wall at a commanded position, and every press yields a stiffness (the slope of force against indentation depth). A browser app plans the scan, draws the unrolled stiffness map live, and reports findings as "stiffer than normal" or "softer than normal" with a location.

To keep a scan short, the planner is adaptive: a coarse pass covers the wall, and only cells that leave the normal band are pressed again on a fine grid.

It is built at about twice anatomical scale from commodity parts: two NEMA 17 steppers, a hobby servo, a 5 kg load cell, a magnetic encoder, an ESP32-S3, and printed PLA. It was the final project of ME 571 Medical Robotics at Boston University, Fall 2026.

> **A student prototype, not a medical device.** It has only been run on a foam-lined PVC phantom.

## Results

From the [final report](report/final-report.pdf), on a phantom with hard and soft inclusions at known positions:

| | Target | Simulated | Hardware |
|---|---|---|---|
| Inclusions found | ≥ 90% | 600 / 600 (200 walls) | **11 / 12** (92%; 95% CI 65–99%) |
| False alarms per scan | ≤ 1 | 0 | **0** |
| Location error | ≤ 5 mm | 0.1–2.7 mm | **0.5 mm** |
| Presses, raster ÷ adaptive | > 2× | 3.35× (452 vs 1,512) | **3.2×** (560 vs 1,780) |
| Adaptive scan time, 100 mm section | < 20 min | 14 min | **17 min** |
| Re-homing repeatability | ≤ 0.2 mm, ≤ 0.5° | — | 0.1 mm, 0.5° |

The one inclusion missed sat just beyond the reachable travel of the advance axis. Forces are nominal: load-cell counts are converted with the manufacturer's scale factor and were not calibrated against masses, which the relative stiffness metric tolerates because every press is tared. Stiffness repeatability at one point and a repeat scan on a second day were not run.

The simulated numbers come from 18,068 paired scans of a modeled phantom; the study, its data and its limits are in [`software/docs/study/`](software/docs/study/REPORT.md).

## How it works

<p align="center"><img src="media/renders/exploded.jpg" alt="Exploded render of the machine" width="820"></p>

| Axis | Mechanism | Range and resolution |
|---|---|---|
| **Advance** | NEMA 17, T8 lead screw, MGN12 rail | 150 mm, 400 microsteps/mm |
| **Rotate** | NEMA 17, printed 20T:80T gears, shaft on six 608 bearings | 360° then unwind, 12,800 microsteps/rev |
| **Press** | MG90S servo, 15T pinion and rack, Ø10 mm dome tip | 15 mm stroke, closed loop on an AS5600 encoder |
| **Sense** | The head is cantilevered on a 5 kg bar load cell (HX711) | Force and depth at every press |

One press: move to (x, θ) → tare → advance the tip to contact → press to 4 mm past contact or 4 N → retract. Stiffness k is the least-squares slope of force against depth from 1 to 3 mm; relative stiffness is k divided by the median k of the run's normal wall. Stiffer at ≥ 1.5×, softer at ≤ 0.7×.

<p align="center"><img src="media/screenshots/live-refining.png" alt="The Lumen app during a scan: 3D view of the probe in the lumen, live stiffness map, and force-depth curve" width="820"></p>

## Repository

| Folder | Holds |
|---|---|
| [`hardware/`](hardware/) | CAD (Fusion archive + STEP), print-ready STLs, bill of materials, electronics reference, 142-step assembly sequence |
| [`firmware/`](firmware/) | ESP32-S3 Arduino sketches: the Bluetooth firmware the machine runs, and the bring-up sketches |
| [`software/`](software/) | The Lumen app, shared core (simulator, planners, metrics), bench tester, simulated study, launch-film pipeline |
| [`docs/`](docs/) | The static site: landing page, the app build, wiring sheet, concept model, bench pages, brand sheet. Plain HTML with fonts and libraries vendored |
| [`report/`](report/) | Final report, presentation, pre-proposal |
| [`media/`](media/) | Renders, photos, screenshots, logo files. Videos are in [`docs/media/`](docs/media/) |
| [`design-history/`](design-history/) | What each revision changed and why, the CAD audit, and what the bench changed |

## Try it

**In the browser, no hardware.** Open the [live app](https://vincentbrunn.github.io/Lumen/app/). It runs on a simulator with the same data interface as the machine:

1. *Device* tab: leave the data source on **Simulator**, press **Connect**, then **Home all**.
2. *Scan setup* tab: press **Start adaptive scan** and confirm.
3. *Live scan* shows the probe, the stiffness map filling in and each force-depth curve. Use the 20× or 50× speed buttons; the demo sector takes about 3.5 minutes at 1×.
4. *Results* lists the findings when the scan ends.

**From source.**

```bash
git clone https://github.com/VincentBrunn/Lumen.git
cd Lumen/software
npm install
npm run app      # http://localhost:5200
npm test
```

**With the machine.** Flash [`firmware/ble_full`](firmware/ble_full/) to an ESP32-S3-DevKitC-1, power up with the tip retracted, and in Chrome choose *Device (Bluetooth)* in the app. The board advertises as `PalpMapper`.

**Build one.** Start with [`hardware/`](hardware/README.md): the BOM, the print list with plate layouts, the [wiring sheet](https://vincentbrunn.github.io/Lumen/wiring/), and the [assembly sequence](hardware/assembly/README.md).

## Watch

| | |
|---|---|
| [Hardware demo](docs/media/hardware-demo.mp4) | Homing, advance, press close-up, scanning inside the phantom (47 s) |
| [A scan in the app](docs/media/sim-scan.mp4) | Coarse pass, then refinement; simulated data (44 s) |
| [Assembly animation](docs/media/assembly-142-steps.mp4) | All 142 steps (4 min) |
| [Launch film](docs/media/launch-film.mp4) | Rendered in Blender from the CAD (1 min 48 s) |

All four play on the [website](https://vincentbrunn.github.io/Lumen/).

## Limits

- The phantom is neoprene on PVC at twice anatomical scale. Neoprene is stiffer and more uniform than rectal wall, and a PLA puck is far stiffer relative to foam than a tumour is to bowel.
- One load-cell axis, nominal force units, 10 samples per second.
- Lumps right at the detection threshold are missed more often by the adaptive scan than by a raster, because the coarse pass never flags them.
- A straight lumen only. A clinical device would need a Ø20–25 mm head, a sheathed and partly flexible shaft on a positioning arm, registration of maps between visits, and a study on ex vivo tissue before any patient use.

## Credits

Built by Vincent Brunn with ME 571 Group 1, for ME 571 Medical Robotics (Prof. Sheila Russo), Boston University, Fall 2026. As stated in the report, AI assistance (Claude, Anthropic) was used to edit text and figures, to check references, and to assist with the firmware, the interface code and the simulation study.

Third-party fonts, libraries and music are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE), covering the source code, the hardware design files, the documentation and the media, except the third-party material listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). To cite the project, see [`CITATION.cff`](CITATION.cff).
