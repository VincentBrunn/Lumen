# Electronics

The drawings live on the **[wiring sheet](../../docs/wiring/index.html)** ([live page](https://vincentbrunn.github.io/Lumen/wiring/)): full schematic with nets that light up on hover, the driver board hole by hole (top, bottom and see-through), the 17-step build-order video, the peripheral wiring drawing, the cable schedule and a 3D model of every board and wire. This file is the short reference.

## Architecture

- **ESP32-S3-DevKitC-1** on a 44-pin screw-terminal breakout. Every sensor and the servo land on the breakout's terminals.
- **Driver board** (7 × 9 cm perfboard): two A4988 stepper drivers in sockets, a 100 µF capacitor at each, the 5 V buck converter standing upright, JST-XH connectors for the two motors, a screw terminal for 12 V in and one for 5 V out. Eight jumpers carry step, direction, enable, 3.3 V and ground from the ESP32.
- **Carriage hub** (2 × 8 cm perfboard on the moving carriage): one place where the servo, encoder, rotation home sensor and HX711 plug in. A ten-wire drag loop joins the hub to the electronics bay; only digital lines and 5 V cross it, so the load cell's analog run stays short.
- **Electronics bay**: base tile 4, behind the advance motor. Power and USB exit the rear.

## Pin map (as built)

| Signal | GPIO | Goes to |
|---|---|---|
| Advance step / direction | 4 / 5 | Advance A4988 STEP / DIR |
| Rotation step / direction | 7 / 15 | Rotation A4988 STEP / DIR |
| Driver enable (active low) | 6 | Both A4988 ENABLE. The firmware starts with the drivers off |
| Servo PWM | 16 | MG90S signal wire |
| I²C SDA / SCL | 8 / 9 | AS5600 encoder (address 0x36, 100 kHz) |
| HX711 data / clock | 12 / 13 | Load-cell amplifier |
| Advance home | 14 | Micro switch, normally-closed contact to ground, internal pull-up. HIGH means pressed or a broken wire |
| Rotation home | 18 | Slotted optical sensor output. HIGH when the gear's blade blocks the slot |

The wiring sheet's 6 December note moves the advance home switch to GPIO21. That breakout terminal turned out to be dead, and the switch went back to GPIO14 the same day. `firmware/ble_full/ble_full.ino` is authoritative.

## Power

12 V supply (≥ 3 A) → rocker switch → driver board 12 V terminal → both A4988 motor supplies and the buck converter. The buck is set to **5.20 V** and feeds the servo and the HX711 over the two thickest drag-loop wires. The ESP32 runs from USB; 3.3 V for the drivers' logic, the encoder and the home sensor comes from the DevKit's regulator. Estimated peaks: 12 V ≤ 2.2 A, 5 V ≤ 1.4 A.

## Settings that matter

- **A4988 current limit:** Vref = 0.80 V gives 1.0 A with R100 sense resistors (I = Vref / (8 × Rs)). Set it with 12 V on and the motors unplugged. Measured holding draw: about 0.3 A at 12 V per motor.
- **Microstepping:** MS1 = MS2 = MS3 = 3.3 V → 1/16 step. Advance 400 microsteps/mm; rotation 12 800 microsteps per shaft revolution.
- **Power-up order:** bring 12 V up with the drivers disabled, then enable. Two drivers starting together pushed a current-limited bench supply into limit.
- **Buck converter:** set 5.20 V on the bench before mounting it.
- **AS5600:** 3.3 V, DIR tied to ground. Check the magnet strength reading at first power-up (a steel screw sits under the magnet).
- **Servo:** the fitted MG90S is a continuous-rotation unit. The pulse width sets speed, not position, so the firmware drives it in short bursts and closes the position loop on the encoder.

## Cables

Modeled length is the swept path in CAD; cut length adds terminations and slack.

| Cable | Run | Conductors | Modeled (mm) | Cut (mm) |
|---|---|---|---|---|
| W1 | Supply → switch → driver board 12 V terminal | 2 × 18–20 AWG | — | ~1000 |
| W2 | Laptop → ESP32 USB | USB-C | — | 1–2 m |
| W3 | Advance motor → driver board | Stock motor lead | 316 | 1 m stock, excess coiled |
| W4 | Advance home switch → breakout | 2 × 24 AWG, twisted | 260 | ~400 |
| W5 | Drag loop: carriage hub → breakout and 5 V terminal | 10 stranded; the 5 V pair 20–22 AWG | 803–884 | 950 per wire |
| W6 | Rotation motor → driver board, beside the drag loop | Stock motor lead | 778 | 1 m stock |
| W7 | Servo → hub, through the head, shaft and service loop | Servo lead + extension | 1073 | ~1150 |
| W8 | Encoder → hub, same path | 4 × 28 AWG silicone | 1030 | ~1100 |
| W9 | Load cell → HX711 | 4 wires | 781 | ~850 |
| W10 | Rotation home sensor → hub | 3 wires | 274 | 300 |
| W11 | HX711 → hub | 5 wires | 63–86 | ~100 |
| W12 | Driver board → ESP32 | 8 Dupont jumpers | 91 | ~150 |

The head cables leave the rear of the shaft into a one-turn service loop sized for ±360° of rotation. The drag loop keeps a constant 752 mm length over the 150 mm of travel with a 26 mm bend radius.

## Bring-up order

1. Cold continuity checks on the driver board.
2. Buck converter to 5.20 V with no load.
3. ESP32 on USB only.
4. 12 V on, motors unplugged: set each A4988's Vref.
5. Power off, plug in the motors. Jog and home each axis.
6. Servo bursts in both directions; encoder at 0x36; tare the load cell.

The sketches for each step are in [`firmware/`](../../firmware/).
