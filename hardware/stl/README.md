# Print files

All STLs are in millimetres and already in print orientation (bed face down). The filename suffix `_x1` / `_x2` is the quantity.

## `v1-machine/` — the machine

Settings used: 0.4 mm nozzle, 0.20 mm layers, PLA, 5% gyroid infill, 3 walls, tree supports on the build plate only. Printed on Bambu Lab X1C printers (256 mm bed).

| # | Part | Notes |
|---|---|---|
| 01 | Head, main half | Rides on the load cell's free end. Tree supports |
| 02 | Head, servo cover | Tree supports |
| 03 | Head plug, rev K | **4 walls, 30% gyroid, brim, no supports.** Flange down. Two side channels carry the load-cell leads into the shaft |
| 04 | Rack + dome tip | Tree supports |
| 05 | Pinion, 15T module 1 | Presses onto the servo spline; M2 screw through the centre; magnet on the screw head |
| 06 | Motor pinion, 20T | Captive M3 nut; set screw goes on the motor shaft's flat |
| 07 | Ring gear, 80T | Prints clean without supports. The home blade is on the bed face: check it is flat |
| 08 | Shaft collar | Captive M3 nut |
| 09 | Rotation yoke | Longest print. Tree supports |
| 10 | Advance carriage | Printed upside down; tree supports under the top |
| 11 | Advance motor mount | Bolt the motor on before the mount goes on the base |
| 12 | KP08 riser | |
| 13 | Advance switch post | |
| 14 | Mouth bushing stand | |
| 15 | Pipe saddle | Print 2 |
| 16A, 16B | Base tile 1, motor end and rail end | Tile 1 is split so each half fits a 256 mm bed. Join with 5 × M3×16 + nuts before the rail goes on |
| 17 | Base tile 2, middle | Tiles print flat top down, no supports |
| 18 | Base tile 3, phantom end | |
| 19 | Base tile 4, electronics bay | |
| 20, 21 | Phantom inclusions 1 and 4 (hard) | Ø20 mm PLA pucks |

`bambu-projects/` holds the seven plates as Bambu Studio projects (plates 1–2 unsliced, 3–7 with the print preset loaded):

| Plate | Parts | Time | Filament |
|---|---|---|---|
| 1 | Yoke, ring gear, both pinions, collar, head halves, head plug, rack, inclusions | 6 h 44 min | 247 g |
| 2 | Carriage, one saddle, mouth stand, motor mount, KP08 riser, switch post | 5 h 55 min | 205 g |
| 3 | Base tile 4, second saddle | 3 h 51 min | 203 g |
| 4 | Base tile 2 | 5 h 07 min | 276 g |
| 5 | Base tile 3 | 4 h 33 min | 257 g |
| 6 | Base tile 1A | 3 h 55 min | 202 g |
| 7 | Base tile 1B | 3 h 58 min | 205 g |

Plate 1 contains the earlier head plug; print `03_head_plug_revK_x1.stl` in its place.

## `v2-shell/` — the enclosure

One shell, 657 × 235 × 191.5 mm, that drops over the machine and fastens only at the bottom: 20 × M3×8 into heat-set inserts in the base-tile walls. One long side is a slide-in 3 mm acrylic window (584.2 × 167 mm, no holes). Power (Ø8) and USB-C (14 × 8.5 mm) exit the rear.

`V2_shell_r3_uncut.stl` is the whole shell. The numbered files are the same shell cut into thirds at x −531 and x −312, joined with 4 × 20 mm printed pins (`4_pin_4x20`, print 12). Each filename ends with the face that goes on the bed.
