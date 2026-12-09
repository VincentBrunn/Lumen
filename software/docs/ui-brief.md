# UI brief: palpation mapper browser app

What the app must do, whatever it looks like. Visual direction is open; that is what the concept round explores. Data shapes are in `data-model.md`.

## Who uses it, where
- **Operators:** Vincent and teammates running scans and validation trials at a bench, on a MacBook Pro in Chrome.
- **Audience:** Prof. Russo (medical robotics; soft sensors and palpation research), TAs and classmates at the final presentation, **projected in a lecture hall from a mirrored MacBook**. Assume a 1920×1080 projector, mediocre contrast and people 15+ m away. Also used at 1440×900 on the laptop itself.
- **Recordings:** a demo video (full-screen browser capture) goes into the presentation and report.

## The story the UI must tell in under 10 seconds
A probe is pressing the inside of a tube, one point at a time; a map of the wall's stiffness fills in; stiff spots light up; the adaptive scan gets there with far fewer presses than a full raster.

## Screens
Every concept needs all of these, populated with simulator data, in every listed state.

### 1. Connect and device
- Data source: **Simulator** or **Device (USB, Web Serial)**. Connect / disconnect. Port name, firmware version, link status. A clear "Simulated data" badge whenever the simulator is on, on every screen.
- Axis status: advance (mm), rotation (°), press depth (mm), force (N), homed yes/no for each axis. Home all.
- **Jog controls** for each axis (advance ±1/±10 mm, rotate ±5/±45°, press in/out), plus a single test press with its live force–depth curve. This is the V1 bring-up gate: "advance, rotate and press each jog from an app button".
- Tare the load cell. Stop (always visible on every screen while anything moves).
- States: disconnected, connecting, connected and unhomed, homed and ready, error (port lost, axis fault).

### 2. Scan setup
- Region: full tube (x 0–150 mm × 360°), or a sector (default demo sector 90° × 60 mm), chosen on a small unrolled diagram.
- Mode: **Raster** (fine grid everywhere) or **Adaptive** (coarse pass then refine). Grid values shown (coarse 15° × 10 mm, fine 5° × 5 mm), editable in an advanced section.
- Press limits: max depth 4 mm, max force 4 N.
- Live estimate: number of presses and minutes, for both modes side by side.
- Optional ground truth for a validation trial: what is in each pocket 1–5 (hard / soft / normal / empty), entered before or after the run.

### 3. Live scan (the demo screen; the most important one)
- **Unrolled 2D map** (axial position × angle around the wall) filling in press by press. Coarse cells visibly larger than fine cells. The current probe position marked.
- **3D tube view**: the same map wrapped onto a cylinder, rotatable, with the probe position shown. Can be secondary on some concepts and the hero on others.
- **Live force–depth curve** of the current press, with the 4 N and 4 mm limits drawn, and the last few presses faded behind it.
- Progress: presses done / planned, elapsed, ETA, pass (coarse / refining / raster). For adaptive runs, a running count of presses saved vs the raster.
- Pause, resume, stop. Playback speed for replays (1× to 50×).
- States: running coarse pass, refining, paused, complete, stopped early, error mid-scan.

### 4. Results
- Final map (2D and 3D). Findings list: each cluster "stiffer / softer than normal" with centre (x mm, θ°), size, mean relative stiffness, nearest pocket number, and location error if ground truth was entered.
- **Adaptive vs raster** panel: presses and minutes for each, the ratio, and whether the same inclusions were found. Replay a stored raster run through the adaptive planner.
- Click a map cell to see its force–depth curve(s).
- Export CSV and JSON. Save the run with a name.

### 5. Trials and validation
- List of saved runs (mode, date, presses, minutes, findings, ground truth).
- **Detection table** across trials: hits, misses and false alarms for hard and for soft inclusions; mean location error; adaptive vs raster summary. This feeds the report (n ≥ 10).
- **Calibration / repeatability mode:** press one spot N times; show the spread of stiffness and any drift.
- Step-loss log: rehoming error after each scan (a repeatability number for the report).

### 6. Settings
- Theme (if the concept has more than one), units display, colour-map choice, reduce motion, sound off by default.
- Grid and limits defaults, stiffness thresholds (stiffer ≥ 1.5×, softer ≤ 0.7× normal), simulator seed and noise.
- Clear local data.

## Content rules
- Footer on every screen: "Student prototype, not a medical device. Force is uncalibrated and shown in nominal N."
- Stiffness is always **relative to normal wall** (1.0× = normal) unless a calibrated value is shown and labelled.
- Findings say "stiffer than normal" or "softer than normal", "suspected inclusion" at most. Never "tumour", never pass/fail/good/bad.
- Diverging colour map centred on normal (1.0×), with a legend that says softer ← normal → stiffer. Must stay readable in colour-vision deficiency and in greyscale (pair with labels or contour/outline on findings).
- Pocket numbers 1–5 are the validation reference; show them as optional overlays.

## Demo constraints
- Live demo: a 90° × 60 mm sector, about 90 presses, about 3 minutes. The full scan is shown as a sped-up replay.
- The live scan screen must read from far away: big map, big numbers, few words.
- Keep a clean area free for a picture-in-picture of the real machine in the recorded video (concept's choice where).
- Nothing may depend on network access at demo time: bundle fonts and assets locally.

## Out of scope now
- Firmware. Real serial protocol (a draft is in `data-model.md`; the UI isolates it in one module).
- Accounts, cloud sync, patient records.
- On-device touch display.
