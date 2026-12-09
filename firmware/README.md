# Firmware

Arduino sketches for the ESP32-S3-DevKitC-1 (Arduino core `esp32` 3.2.0, partition scheme "Huge APP (3MB No OTA)"). No third-party libraries: BLE, I²C, the HX711 and the AS5600 are driven with the core's own APIs.

| Sketch | What it does |
|---|---|
| [`ble_full/`](ble_full/) | **The firmware the machine runs.** Whole machine over Bluetooth Low Energy |
| [`sensor_test/`](sensor_test/) | Bring-up 1: every sensor printed 5× a second, servo bursts on command. Drivers held off |
| [`bench_test/`](bench_test/) | Bring-up 2: whole system over USB serial. Homes rotation, jogs both steppers, servo, load cell |
| [`ble_test/`](ble_test/) | Bring-up 3: BLE link only, with a round-trip timing page (`ble_monitor.html`) |
| [`ble_motor/`](ble_motor/) | Bring-up 4: BLE link plus one stepper jogged from a hardware-timer interrupt |

## `ble_full`

The board advertises as **PalpMapper** with the Nordic UART Service. Ten times a second it sends one status line (position of both axes, home flags, encoder, load, servo state); everything it receives is a short text command. USB serial at 115 200 baud takes the same commands.

Nothing moves at power-up: the drivers start off and nothing homes until told to.

| Command | Action |
|---|---|
| `e` / `o` | Drivers on / off |
| `h`, `ha`, `hr` | Home both axes, advance only, rotation only |
| `a 5` | Advance +5 mm (stays within 0–150 mm once homed) |
| `r 30` | Rotate +30° (at most 90° per command, ±370° net) |
| `s` | Stop the current move |
| `t` | Tare the load cell |
| `k F D` | One press: push until the load reaches `F` counts or the tip is `D` encoder counts past contact, then retract to where the push started. Streams force and travel while pushing |
| `ke [N]` / `kr` | Extend the tip to `N` counts above the floor and hold / retract to the floor |
| `kc N`, `km N` | Contact threshold and maximum extension. Both are saved in flash |
| `va 4`, `vr 30` | Advance speed (0.5–6 mm/s) and rotation speed (3–45 °/s) |
| `f`, `b`, `g 10`, `v`, `d`, `n`, `c`, `x` | Low-level servo control for the bench |

The full list, the status-line format and the pin map are in the header comment of `ble_full.ino`.

### Two safety guards on the press axis

- **Floor.** The rack must be fully retracted at power-up; the encoder reading at boot is the floor. The servo never drives back past it, and backward moves are refused until one forward move has shown which way the encoder counts. **Power up with the tip retracted.**
- **Ceiling.** Forward drive stops at the maximum extension (`km`), so the rack can't be pushed out of the pinion.

### Bench pages

`palp_bench.html` (every control by hand) and `palp_ring.html` (speeds, maximum extension, a single press, one test ring with a points table) talk to the board from Chrome over Web Bluetooth. They are single files with no dependencies. Open them from a web server or the hosted copies ([bench](https://vincentbrunn.github.io/Lumen/bench/palp_bench.html), [ring](https://vincentbrunn.github.io/Lumen/bench/palp_ring.html)); Web Bluetooth needs Chrome or Edge on a secure origin.

The app in [`software/`](../software/) uses the same link ("Device (Bluetooth)").

## Units

Force is in raw load-cell counts on the wire. The app shows "nominal newtons" (counts ÷ 10 000, the manufacturer's scale factor); the cell was not calibrated against masses. Every press is tared, and stiffness is reported relative to the run's normal wall, which is why the relative metric tolerates this.

## A second, separate firmware

[`software/firmware/`](../software/firmware/) holds a PlatformIO firmware with a newline-JSON serial protocol, a hardware abstraction layer and tests that run on the host, written before the hardware existed, together with a browser bench tester. It builds and its tests pass, but it has **not been flashed to the board**. The machine was brought up and run with the sketches in this folder.
