# Design history

How Lumen got from a one-paragraph idea on 16 November 2026 to a machine that scanned a phantom on 7 December: what was decided, what each revision changed and why, what the CAD audit found, and what the bench changed.

This is a record, not a specification. Where it and the current files disagree, the files in [`hardware/`](../hardware/), [`firmware/`](../firmware/) and [`software/`](../software/) are right.

- [Timeline](#timeline)
- [Concept and scope](#concept-and-scope)
- [Mechanical revisions A–K](#mechanical-revisions-ak)
- [Electronics revisions](#electronics-revisions)
- [Enclosure (V2)](#enclosure-v2)
- [CAD audit, 23 November](#cad-audit-23-november)
- [Bench bring-up, 5–7 December](#bench-bring-up-57-december)
- [Software and firmware](#software-and-firmware)
- [What the build taught](#what-the-build-taught)

## Timeline

| Date | Milestone |
|---|---|
| 16 Nov | Concept reviewed in four stages: definition, prior art, stress test, concept geometry. Interactive [concept model](../docs/concept/index.html) built |
| 18 Nov | Concept chosen over four alternatives and approved by the instructor. [Pre-proposal](../report/pre-proposal.pdf) submitted |
| 19 Nov | Plan, order list and baseline CAD. Advance axis re-laid out as one centred stack |
| 21 Nov | Parts ordered. CAD revisions A–D: every bought part modeled to its datasheet. Wiring sheet rev B |
| 22 Nov | First physical build. Revisions E (build feedback), F (electronics modeled 1:1) and G (assembly-order fixes). 142-step assembly sequence checked |
| 23 Nov | CAD audit: five fixes, no blockers. App direction chosen from six UI concepts and built the same day |
| 24–25 Nov | Simulated validation study (18,068 paired scans). Launch film rendered. Print files exported |
| 27 Nov | Revision I: base tile split to fit the printers |
| 2–5 Dec | Driver board rev C built. Revisions J and K (head plug). Carriage hub rebuilt on screw terminals. Enclosure designed and printed |
| 5 Dec | Bench bring-up: both steppers, rotation homing, servo, encoder and load cell validated |
| 6–7 Dec | Whole machine running over Bluetooth; ring and adaptive scans on hardware |
| 7 Dec | Report and slides submitted |

## Concept and scope

**The idea.** A rigid probe enters a lumen, presses the wall point by point with a dome tip, and records force against depth, so that wall stiffness can be drawn as an unrolled map and compared between visits. The clinical target is an objective, recordable version of the digital rectal exam used in watch-and-wait surveillance after rectal cancer treatment.

**Framing.** The device is the end effector of a positioning robot arm, not a handheld tool. For cost, a printed benchtop stage stands in for the arm.

**Decisions fixed at the start**

| Item | Decision | Reason |
|---|---|---|
| Scale | 4 in PVC phantom, about 2× anatomy | Commodity load cell, servo and encoder fit in the head. Press force scales with length squared, so a smaller probe needs a finer sensor |
| Phantom | PVC pipe, foam liner with pockets for hard, soft and normal inclusions. No silicone, no gelatin | Never spoils; a new trial is a one-minute swap; silicone moulds take too long to get right |
| Axes | Advance and rotate outside the lumen (steppers); press inside the head | Only a small servo, the encoder and the load cell have to fit in the head |
| Rotation | Turn the whole shaft 0–360°, then unwind | No slip ring |
| Contact | Discrete presses, not sliding | Controlled indentation gives force against depth, which is a stiffness |
| Depth | Measured by an encoder on the pinion, not taken from the servo command | The servo command is not a position |
| Force | Bought bar load cell, tared before each contact | No hand-bonded strain gauges; the tare removes cable drag and drift |
| Position | Step counts after homing; no encoders on the steppers | Resolution is far finer than the 5 mm × 5° grid; re-homing after a scan measures any step loss |
| Planning | The browser plans the scan; the microcontroller only executes | The planner can change without reflashing, and everything can run on a simulator |
| Bend | Out of scope. Straight lumen only | Future work |

**Stress test.** The first thing that had to work was that a press through the liner separates hard, normal and soft, repeatably. The largest risks named in advance were foam drift over repeated presses, noisy force with the servo riding on the load cell, the rotation stage for a 42 mm shaft (the one non-standard mechanism), and schedule.

**What was known about prior work.** Adaptive palpation inside a lumen had been published in 2025 with an optical-coherence tactile probe on a continuum endoscope. The claim was therefore narrowed to: a commodity load cell, a full 360° wall map, and an explicit press count against a raster. The [final report](../report/final-report.pdf) has the full comparison with references.

## Mechanical revisions A–K

Every revision was made in one Fusion file with a named backup taken first. Each was followed by an interference check at home and at full advance.

| Rev | Date | What changed | Why |
|---|---|---|---|
| Baseline | 19 Nov | Whole machine in one file. Rail, lead screw, carriage, yoke and shaft stacked on one centreline | The first layout had rail and screw side by side; centring removes the racking moment |
| A | 21 Nov | Bought parts remodeled from datasheets: bearings, T8 nut, coupler, pillow block, rail, load cell. Clearance bosses for bearing inner rings. Rear rollers moved 1 mm | An outer ring rubbed a yoke plate in CAD once the real bearing geometry was in |
| B | 21 Nov | Parts on hand confirmed: both motors' exact models, MG90S servo (pocket widened), DAOKI lever switches. Pinion in three bore sizes (Ø4.6 / 4.8 / 5.0) | Servo spline diameter varies about 0.2 mm between units: print all three, keep the one that presses on |
| C | 21 Nov | Printability pass: fillets on tall 90° bends, chamfers on every bed-face edge, one continuous bed face per part. **Rotation home changed from a lever switch to a slotted optical sensor** with a blade on the ring gear | Non-contact home on the rotating part is more repeatable and has nothing to bend |
| D | 21 Nov | Head plug and head body redone for the load cell that was actually bought: 75 mm long with 4 × M4, not 80 mm with M5 + M4 | The listing drawing differed from the assumed part |
| E | 22 Nov | After the first physical build. **Head split in two** (main half on the load cell, plus a servo cover) instead of a one-piece body with a slide-in cartridge. **Base changed from a wood board to printed tiles.** Home blade printed into the ring gear. Ring gear and collar clamp with radial M3 screws and captive nuts. Motor pinion gets a D-bore. Encoder wired with four soldered 28 AWG wires, no connector at the head. Every joint given a modeled fastener | The cartridge was hard to assemble; hand-drilled holes in a board never line up, printed holes do; set screws tapped into plastic stripped. From here on the standard was "build-complete": nothing in the CAD without a defined way to fasten it |
| F | 22 Nov | Electronics modeled 1:1: driver board with every component at its hole position, breakout, carriage hub, and every wire as a swept body at real diameter. Electronics bay added as a fourth base tile behind the advance motor. **Tile fasteners changed from heat-set inserts to captive hex nuts dropped in from below** | Modeling the wires showed five cut lengths were too short, by 25 to 430 mm (the drag loop and the service loop were both longer than estimated). Captive nuts are faster and can't pull out |
| G | 22 Nov | Fixes from the assembly-sequence check: a lip on the servo cover that trapped the servo; counterbores that stopped short of the curved skin; a relief so the lead-screw nut can slide into the carriage | Each was a step that could not physically be performed in order |
| H | 23 Nov | Provisions for the enclosure: 22 M3 heat-set inserts in the tile walls, nylon standoffs under the boards, flat tile tops so tiles print upside down, rear cable lip removed. Yoke wall tops squared (H2) | Lets the enclosure be added later without reprinting the base; square tops print cleanly |
| I | 27 Nov | Base tile 1 (348 mm long) split at x −428 into 1A and 1B with a five-screw seam | 348 mm does not fit a 256 mm printer bed. An earlier note that it fit a 350 mm bed left 1 mm per end and no brim |
| J | 3 Dec | Head plug refit: Ø33.2 mm slip-fit spigot, held in the shaft by 2 × M3 button-head screws into heat-set inserts. No glue | The plug has to come out again to service the head wiring |
| K | 3 Dec | Head plug gains two 3.5 × 6 mm side channels running its full length | The load cell's leads leave its side faces; the channels take them straight back into the shaft without rolling the cell |
| — | 5 Dec | Head pinion test variants for an M2.5 clamp screw with the magnet seated flush on the screw head | The spline press fit works, but printed plastic on a metal spline will wear and lose drive |

## Electronics revisions

| Rev | Date | What changed | Why |
|---|---|---|---|
| A | 19–21 Nov | First schematic: ESP32-S3, two stepper drivers, buck converter, HX711 on 5 V with 3.3 V logic, bulk capacitor at the servo, rocker switch on 12 V | — |
| B | 21 Nov | A4988 drivers replace TMC2209 (on hand; no UART). MG90S replaces SG90. DROK mini buck replaces LM2596. Lever micro switches for home | Use what is on hand; metal servo gears |
| B2 | 22 Nov | ESP32 moves onto a 44-pin screw-terminal breakout. A separate 7 × 9 cm driver board carries both drivers, the buck and the motor connectors. A perfboard hub on the carriage replaces a terminal block. Rotation home moves to GPIO18. Bay moves behind the advance motor | Two side-by-side breadboards did not hold the DevKit; screw terminals take every field wire; only digital lines and 5 V cross the moving loop |
| — | 2 Dec | Buck converter mount corrected: its pins are one row at 2.54 mm, so it stands upright on a 1 × 4 header | The drawing assumed four corner legs |
| C | 3–4 Dec | Driver board simplified: external pull-ups, the RC filter on the home switch, the series diode and the 22-way ribbon are removed. Eight jumpers remain | The encoder module has its own pull-ups, the ESP32 has internal pull-ups plus firmware debounce, and the DevKit has its own reverse-current diode |
| — | 5 Dec | Carriage hub rebuilt on screw terminals | Easier to rework than soldered header groups |
| — | 6 Dec | Advance home switch moved to GPIO21, then back to GPIO14 | The GPIO21 terminal on the breakout was dead |

The [wiring sheet](../docs/wiring/index.html) is drawn at rev B with the later changes recorded in its change log.

## Enclosure (V2)

Three designs, in order:

1. **Consumer concept (19 Nov).** One hollow housing over the whole drive, a status ring around the shaft exit and a touch display on top. An exploration only; the display was dropped from scope on 22 November in favour of a laptop browser.
2. **Bolt-on cover (23 Nov).** Ten parts, 56 screws, a screwed-on acrylic side. Superseded.
3. **Unibody shell (5 Dec, built).** One printed shell, 657 × 235 × 191.5 mm, plus a slide-in 3 mm acrylic side with no holes. Fixed only at the bottom with 20 × M3×8 into the revision H inserts. Checked for interference at home and at full advance. Printed in thirds joined by pins.

## CAD audit, 23 November

An audit of the whole assembly before committing to prints, run on a copy with the original untouched.

**Verdict:** no blockers. Buildable, with flags.

**Five fixes made**

| Where | Problem found | Fix |
|---|---|---|
| Rotation motor | The pinion's set screw landed on the round of the shaft: the shaft flat and the pinion's D-flat were clocked 78.5° apart | Flat re-cut to face the set screw |
| Motor pinion nut | The captive nut sat corner-to-corner across its pocket | Nut turned 90° |
| Motor pinion pocket | With the nut on its flats, its corner bottomed 0.1–0.3 mm short of the screw hole | Pocket deepened 0.3 mm |
| Advance motor mount | Heads of the two lower motor screws clipped the mount foot by about 1 mm | Ø6.2 relief |
| Home switch screws | Modeled at the slot centre, 0.7 mm from the switch's holes | Moved |

**Sweeps that passed**

- Rotation, full bodies, −15…375° in 5° steps against 28 neighbours (17,696 pair checks): no contact. Smallest gaps: 0.5 mm axial float (by design), 1.25 mm home blade to sensor slot wall.
- Gear mesh through two tooth pitches at 0.25°: no overlap. Free play about 1.3° at the pinion.
- Advance at eight positions from −2 to 152 mm: 10 mm clear of the pillow block at full travel.

**Flagged, not fixed in CAD**

- Five cable cut lengths too short (see [`hardware/electronics`](../hardware/electronics/README.md) for the corrected values).
- Rotation home input floats if its wire opens: use the internal pull-up.
- Servo supply drops to about 4.5 V at stall over thin wire: use 20–22 AWG for the 5 V pair and fit the bulk capacitor.
- Two parts were still placeholders pending measurement (the breakout and the HX711 hole pattern).

**Limits the audit stated about itself:** it did not reach the planned depth on every subsystem; cables were not swept under motion; bend radii were taken from body names rather than re-measured; tool access was not re-run. The first attempt at the rotation sweep timed out because it used boolean intersections on the 80-tooth gear; it was re-run by minimum distance.

## Bench bring-up, 5–7 December

**5 December.** Rotation homing, both steppers, the servo in both directions, the encoder and the load cell all validated on the bench with the bring-up sketches in [`firmware/`](../firmware/).

| Finding | Consequence |
|---|---|
| A4988 Vref set to 0.80 V (1.0 A). Holding draw about 0.3 A at 12 V per motor | — |
| Two drivers starting together pushed a 1–2 A limited supply into current limit | Bring 12 V up with the drivers disabled, then enable |
| The fitted MG90S is a **continuous-rotation** unit: pulse width sets speed, not position | The press axis became closed-loop on the encoder: short bursts until the encoder has moved the required amount |
| 1500 µs is not the servo's true stop; at ±40 µs one direction stays in the dead band | Burst offset set to ±100 µs |
| Advance direction inverted relative to the drawing | One constant in firmware |

**6 December.** Whole machine over Bluetooth Low Energy (`ble_full`). Steps are generated from a hardware-timer interrupt so the status stream keeps running while a motor moves.

**7 December.** Two guards added to the press axis after the continuous servo made over-travel possible: a floor (the encoder reading at power-up; the servo never drives back past it) and a ceiling (a saved maximum extension, so the rack can't leave the pinion). On-board press command with force and depth limits.

**As built vs as designed**

| Designed | As built |
|---|---|
| Web Serial over USB | Bluetooth Low Energy (USB serial still accepts the same commands) |
| HX711 at 80 samples/s | 10 samples/s |
| Two layers of 6.35 mm liner, bore 76.9 mm | One layer, bore 89.6 mm |
| Positional servo commanded by angle | Continuous servo, closed loop on the encoder |
| Press to 4 N | Press to a load-cell count limit; newtons are nominal (manufacturer's scale factor, not calibrated) |
| PlatformIO firmware with a JSON protocol and a browser bench tester | Arduino sketches with single-letter text commands. The PlatformIO firmware was written and host-tested before parts arrived and was never flashed |

## Software and firmware

| Date | Milestone |
|---|---|
| 22 Nov | Decision: a laptop browser app is the only interface. No on-device display |
| 23 Nov | Shared core written first (simulator, planners, metrics, store), so every screen runs without hardware. Six different UI concepts built on it and compared; a 3D-first design chosen and built into the app with light and dark themes |
| 24 Nov | Core hardened with property tests. Simulated study designed, run and analysed; twelve findings logged against the core, including the case where more than half of a scan's presses are abnormal and the median reference flips |
| 24–25 Nov | Bench tester and PlatformIO bench firmware with a shared fixture file checked on both sides |
| 5–6 Dec | Bring-up sketches; Bluetooth link; whole-machine firmware |
| 7 Dec | App on Bluetooth: Demo tab with a live 3D twin, click-to-go on the unrolled wall, test ring. Named Lumen |

Detail is in [`software/docs/decisions.md`](../software/docs/decisions.md) and [`software/docs/study/`](../software/docs/study/).

## What the build taught

- **Model the bought parts exactly before printing anything.** Revisions A, B and D exist because a bearing, a servo and a load cell differed from what was assumed.
- **Model the wires.** Sweeping every cable at its real diameter found five that would have been cut too short and one drag loop that had nowhere to go.
- **Check the order, not just the fit.** Three parts fitted at their final position and could not be put there. A straight-line insertion check is cheap and found all three; it also raised one false alarm, because real parts can tilt.
- **Give every joint a fastener in CAD.** "Build-complete" as a standard removed improvisation at the bench.
- **Printed holes line up; drilled ones don't.** The printed-tile base replaced the wood board after the first build.
- **A simulator with the device's interface pays for itself.** The app, the planner and the analysis were finished and tested before the hardware moved, and the same screens drove the machine with one new data source.
- **Don't trust a part's name.** The servo was continuous-rotation. Because depth was already measured on the pinion rather than assumed from the command, the design absorbed it.

## Not done

Listed in the report as next steps: stiffness repeatability at a single point, a repeat scan on a second day, and calibration of the load cell against reference masses. The phantom is neoprene at twice anatomical scale; a silicone or ex vivo phantom is the next step before any claim about tissue.
