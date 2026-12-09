# Wiring snapshot for firmware (taken 2026-11-23 from the wiring page, sheet E-1 rev B; driver board updated to rev C on 2026-12-05)

**Rev C (built 12/4):** GPIOs unchanged. Removed from the driver board: R2/R3 (I²C pull-ups: the AS5600 module's own), R4 (EN pull-up), R5 + C5 (S1 pull-up and filter: ESP32 internal pull-up + firmware debounce), D1 (the DevKit's own reverse-current diode), J4 and the ribbon. The driver logic now reaches the ESP32 by eight jumpers: STEP/DIR/EN from the jumper rows (row 10), and J5 (5V → J1-21, GND → J1-22, 3V3 ← J1-1). The carriage hub's 3V3 comes from J1-2 (drag-loop core 4).

Source: the wiring sheet, `docs/wiring/index.html` at the repository root. That page wins if it changes. Its schematic drawing still shows rotation home on IO21; its change log (C2, 11/22) moves it to **GPIO18**, which is what is used here.

## ESP32-S3-DevKitC-1 pins in use (all on the J1 row)
| GPIO | Net | Goes to | Notes |
|---|---|---|---|
| 4 | ADV_STEP | U2 A4988 STEP (advance) | |
| 5 | ADV_DIR | U2 DIR | |
| 6 | DRV_EN | U2 EN **and** U3 EN | One line for both drivers (tied on the board). A4988 EN is active-low. Rev C: no pull-up; the carriers' 100 kΩ pull-downs hold EN low, so the drivers are energised from power-up until the firmware's first write |
| 7 | ROT_STEP | U3 A4988 STEP (rotation) | |
| 15 | ROT_DIR | U3 DIR | |
| 16 | SERVO_PWM | M3 MG90S signal | LEDC, 50 Hz |
| 18 | ROT_HOME | S2 LM393 slot sensor DO | Module drives the line itself; ESP32 internal pull-up only |
| 8 | I2C_SDA | U6 AS5600 | Address 0x36. Pull-ups: the module's own (rev C has no R2/R3) |
| 9 | I2C_SCL | U6 AS5600 | |
| 12 | HX_DOUT | U5 HX711 DAT | 80 samples/s |
| 13 | HX_SCK | U5 HX711 CLK | |
| 14 | ADV_HOME | S1 lever switch, NC to GPIO, C to GND | Rev C: ESP32 internal pull-up only, debounced in firmware. Reads **HIGH when pressed or when the wire is broken** |

Free: GPIO 1, 2, 10, 11, 17, 21, 39–42, 47. On-board RGB LED: GPIO38 (DevKit v1.1) or GPIO48 (v1.0); which one is unknown until the board is checked.
Never drive: strapping pins 0, 3, 45, 46; USB 19, 20; UART0 bridge 43, 44; PSRAM 35–37.

## Drivers and mechanics
- 2× A4988, MS1–MS3 tied to 3V3 = **1/16 microstep**. RST tied to SLP. Vref ≈ 0.80 V (1.0 A on R100 boards).
- Advance: NEMA 17 (200 steps/rev) + T8 lead screw, 8 mm lead → 3200 microsteps/rev → **400 microsteps/mm**. Travel 150 mm.
- Rotation: NEMA 17 through a 4:1 printed gear → 12800 microsteps per output rev → **35.556 microsteps/° of shaft**. 0–360°, then unwinds (no slip ring).
- Press: MG90S drives a rack and pinion; AS5600 on the pinion axle measures depth (~0.012 mm per count, est.). Rack end stops are not yet measured: the servo limits must be found on the bench.
- Load cell: 5 kg bar + HX711. If the sign is backwards the wiring fix is swapping A+ and A−; the software fix is a sign flag.
- Power: 12 V in → drivers; buck set to 5.20 V → servo, HX711 analog, ESP32 5V pin directly through J5 (rev C, no D1). USB stays plugged in during runs; with 12 V off, pull the J5 5V jumper.

## Bring-up order from the wiring page (the tester follows this)
1. **Cold checks** (meter, nothing powered): no rail shorted to GND; each motor has two coil pairs of 1–5 Ω; driver orientation.
2. **Buck alone:** trim to 5.20 V.
3. **ESP32 on USB only:** blink the RGB LED.
4. **Drivers:** set Vref 0.80 V with motors unplugged; then plug motors in, power on (rev C: the drivers hold until the firmware drives DRV_EN high a few ms after reset).
5. **Axes:** jog advance slowly; trip S1 by hand, GPIO14 goes HIGH; pull S1's connector, also HIGH. Repeat for rotation and S2 on GPIO18. Then home each axis.
6. **Servo:** with no tip load, sweep slowly; note the angles where the rack hits its ends; set limits inside them.
7. **AS5600:** I²C scan finds 0x36; turning the pinion moves the count smoothly; magnet status says detected.
8. **HX711:** raw counts steady at rest and rise when the tip is pressed.
9. **V1 gate:** advance, rotate and press each from an app button, then all together, then one full ring.
