# CAD

| File | Format | Use |
|---|---|---|
| `lumen-assembly.f3d` | Autodesk Fusion archive | Full parametric history. In Fusion: File → Open → Open from my computer |
| `lumen-assembly.step` | STEP | Neutral format for any other CAD system |

Both were exported on 9 December 2026 from version 14 of the Fusion document "ME571 Palpation Mapper - V2 unibody shell (Dec 5 V1 + shell)", the last and most complete file: the whole V1 machine at its 5 December state, plus the V2 enclosure. Units are millimetres.

## What is in the assembly

61 top-level components. Names end in `(print)` for printed parts and `(ref)` for bought parts modeled to their datasheets.

- **Probe:** shaft, head plug, head main half, head servo cover, rack + dome tip, 15T pinion, MG90S, AS5600 board, load cell.
- **Rotation stage:** yoke, six 608 bearings on M8 axles, 80T ring gear with the home blade, 20T motor pinion, shaft collar, NEMA 17, slotted optical sensor.
- **Advance stage:** MGN12 rail and block, carriage, T8 screw, nut, coupler, KP08 pillow block and riser, NEMA 17 and mount, home switch and post.
- **Phantom:** pipe, liner, five inclusion pucks, two saddles, mouth bushing stand with three 608 bearings.
- **Base:** tiles 1A, 1B, 2, 3 and 4 (electronics bay).
- **Electronics, modeled 1:1:** driver board with every component at its hole position, ESP32-S3 DevKit on its breakout, carriage hub, HX711, and every wire W1–W12 as a swept body at its real diameter.
- **Fasteners:** one component per revision (E, F, H, I, J, V2 shell), every screw, nut and insert modeled.
- **V2 enclosure:** unibody shell, 3 mm acrylic window, 20 × M3×8 screws, and the shell's print pieces (hidden by default).

## Axes

X along the shaft and pipe axis (forward into the pipe), Y up (the press direction at 0°), Z lateral. The origin is on the shaft axis at the press axis, with the carriage at home.

## Checks that were run in this file

- Interference at home and at +150 mm advance: only intended overlaps remain (threads in pilots, inserts in bores, wire ends in terminals, the gear mesh).
- Rotation swept through −15…375° in 5° steps against 28 neighbouring bodies: no contact. Smallest gap 0.5 mm (ring gear and collar to the yoke plates, axial, by design).
- Gear mesh swept through two tooth pitches at 0.25°: no overlap.
- Every part, fastener and insert has a straight-line insertion path in the assembly order (142 steps).

Details and limits of those checks: [`design-history/`](../../design-history/).
