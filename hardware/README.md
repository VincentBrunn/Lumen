# Hardware

Everything needed to build the machine: CAD, print files, electronics and the assembly sequence.

| Folder | Holds |
|---|---|
| [`cad/`](cad/) | The full assembly as a Fusion archive (`.f3d`) and as STEP |
| [`stl/v1-machine/`](stl/v1-machine/) | Every printed part of the machine, in print orientation, plus Bambu Studio plate projects |
| [`stl/v2-shell/`](stl/v2-shell/) | The printed enclosure, cut into pieces that fit a 256 mm bed |
| [`electronics/`](electronics/) | Pin map, power, cable schedule. The drawings are on the [wiring sheet](../docs/wiring/index.html) |
| [`assembly/`](assembly/) | The 142-step, collision-checked assembly sequence and its animation |
| [`bom.csv`](bom.csv) | Bill of materials |

## The machine in one paragraph

A 1-1/4 in PVC probe shaft carries a Ø58 mm palpation head into a phantom lumen (4 in PVC pipe lined with 6.35 mm neoprene, wall bore 89.6 mm). Three axes position and press:

| Axis | Drive | Range | Resolution | Home |
|---|---|---|---|---|
| Advance | NEMA 17 + T8 lead screw (8 mm lead) on an MGN12 rail | 150 mm | 400 microsteps/mm | Hinge-lever micro switch |
| Rotate | NEMA 17 through printed 20T:80T gears (4:1); shaft rides on six 608 bearings | 0–360°, then unwinds (no slip ring) | 12 800 microsteps/rev | Slotted optical sensor on a blade printed into the ring gear |
| Press | MG90S servo, 15-tooth module-1 pinion, rack with a Ø10 mm dome tip | 15 mm stroke | AS5600 12-bit encoder on the pinion | Fully retracted at power-up |

The head is cantilevered on a 5 kg bar load cell, so the cell carries the reaction of every press. Base, mounts, gears and head are printed PLA; the base is five tiles bolted together with captive M3 nuts.

Coordinates used everywhere (CAD, firmware, app): X along the lumen axis, positive into the pipe; angle θ measured from +Y (up) toward +Z; millimetres.

## Revision status

The CAD and STL files here are the state of 5 December 2026: machine revisions A–K plus the V2 enclosure (shell r3). What changed in each revision, and why, is in [`design-history/`](../design-history/).

Known differences between the files and the machine as it ran:

- The advance home switch is on **GPIO14**. The wiring sheet's last note moves it to GPIO21; that breakout terminal turned out to be dead and the switch went back. The firmware is authoritative.
- The phantom liner is **one** layer of 6.35 mm neoprene. The CAD still models two layers (bore 76.9 mm).
- The assembly animation predates revisions H2, J and K (see [`assembly/`](assembly/)).
