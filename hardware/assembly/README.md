# Assembly sequence

142 steps in 9 stages. Animation: [`assembly-142-steps.mp4`](../../docs/media/assembly-142-steps.mp4) (4 min 10 s; a soldering iron is shown for heat-set inserts and a hex key for screws).

## How it was checked

Every part, fastener and insert has a step. Each step moves the part along a straight path from 25–320 mm away to its seat, and at 2–8 mm intervals along that path the part is intersected with everything already installed. Overlaps that are intended in the design (threads in self-tap pilots, inserts in their bores, the gear mesh) don't count as long as they are no bigger than at the final seat; any other overlap is a blocked step. Up to six directions are tried per step. Wires are flexible and were not checked.

The checker only tries straight-line moves, so a part that goes in by tilting can show as blocked when it isn't. One such case came up: the rotation motor is 61 mm long with its shaft and the gap between the yoke plates is 55 mm, yet on the printed parts it slides in between the plates at an angle.

All 142 steps are clear with the order rules below.

## Order rules

1. **Head.** The rack goes in from the top, through the dome bore. Put the pinion, its M2 screw and the magnet on the servo first, then drop the servo into the cover.
2. **Advance motor.** Bolt it to its mount on the bench (4 × M3×10) before the mount goes on the base tile. Once the mount's base screws are in, the lower motor screws can't get past their heads.
3. **Yoke to carriage.** Bolt the yoke on (4 × M5×12) before fitting the two bearings that sit directly above the M5 screws.
4. **Lead screw.** It goes in from the front, before the mouth bushing stand.
5. **Phantom before probe.** The head's home position is inside the liner and the rear saddle sits under the head plug. The pipe slides on from the front. The saddles bolt on from under the tile.
6. **Shaft collar.** Put its M3 nut in first, slide it along the axis to the yoke plate, and clamp it after the probe is in. Set the 0.5 mm axial float with a feeler gauge.
7. **Probe.** The whole probe (head + shaft) goes in from the front: through the liner, the mouth rollers, the collar, then both yoke plates.
8. **Ring gear.** Nuts into the rear-face slots first. Turn the gear about 30° so the home blade misses the sensor slot, slide it on, then rotate it home.
9. **Rail block.** Slide it on from the rail's front end after the rail screws are in. Keep the balls in.

## Stages

1. **Head unit** (on the bench)
   - Main half: 2 × M3 heat-set inserts from the split face. Rack in from the top. Encoder board with its four wires soldered.
   - Cover: servo with pinion, M2×6 screw and magnet, dropped in. 2 × M2×6 tab screws.
   - Close the cover: 2 × M3×12, 2 × M2×6.
   - Load cell in from the rear, leads out of the side faces, 2 × M4×12 from the top. Head plug, 2 × M4×10. 2 × M3 heat-set inserts into the plug's top.
   - Load-cell leads into the plug's side channels; servo and encoder wires through the plug's centre pass.
2. **Probe shaft**
   - Deburr both ends. Drill 2 × Ø3.4 through the wall on one line, 6 and 34 mm from the front end.
   - Feed the leads through, push the shaft over the plug until the flange seats, 2 × M3×10 button-head screws into the plug's inserts. No glue.
3. **Rotation yoke unit**
   - Four of the six 608 bearings on M8×25 axles with nuts.
   - Motor in between the plates, shaft through the rear plate, 4 × M3×10. Pinion (captive nut first), set screw on the flat.
   - Slotted optical sensor, M3×8.
4. **Carriage unit**
   - 4 × M5 heat-set inserts. Lead-screw nut in from the front, 4 × M3×10.
   - HX711 and carriage hub, 4 × M2×6 each.
5. **Base**
   - Tiles joined in order; each seam takes 5 nuts from below and 5 × M3×16.
   - 10 rail nuts, rail, 10 × M3×10; rail block.
   - Motor-mount sub-assembly (rule 2), 2 × M3×14.
   - Electronics-bay tile and its seam.
   - Pillow block on its riser, 2 × M4×25.
   - Switch post, M3×14 + M3×16; micro switch, 2 × M2×10.
6. **Electronics bay**: driver board and breakout, 4 × M2×6 each; DevKit onto the breakout.
7. **Integration**
   - Carriage unit onto the rail block, 4 × M3×10.
   - Yoke unit, 4 × M5×12; then the last two bearings.
   - Lead screw; mouth bushing stand, 2 × M3×14, three bearings.
   - Collar (rule 6).
   - Saddles from below, pipe, liner and inclusions.
8. **Probe in**: probe unit from the front; clamp the collar; ring gear (rule 8) and its two radial clamp screws.
9. **Wiring**: bay cables; drag loop; service loop and the hub connections. Solder the drag-loop wires into the hub before the carriage goes on the rail: it is easier at the bench.

## Fastener counts

| Size | Count |
|---|---|
| M2×6 | 29 |
| M2×10 | 2 |
| M2 nylon standoff, 8 mm | 8 |
| M3×6 set screw / ×8 / ×10 / ×12 / ×14 / ×16 | 1 / 1 / 31 / 2 / 5 / 18 |
| M3 nuts | 35 |
| M3 heat-set inserts | 6, plus 22 in the tile walls for the enclosure |
| M4×10 / ×12 / ×25, M4 nuts | 2 / 2 / 2, 2 |
| M5×12, M5 heat-set inserts | 4, 4 |
| M8×25 bolts, M8 nuts | 9, 9 |

Counts are from the CAD at the 23 November audit. Later revisions add 5 × M3×16 and 5 nuts (tile 1 seam), 2 × M3×10 button heads and 2 inserts (head plug to shaft), and 20 × M3×8 for the enclosure.

## What the animation does not show

It was rendered on 22 November. Since then: the yoke's plate window was removed (the motor slides in without it), the yoke wall tops were squared for printing, base tile 1 was split in two, and the head plug gained radial screws and side cable channels. The yoke stage still carries a "REV G FIX" caption on the motor step. Every other step is current.
