# Firmware (ESP32-S3-DevKitC-1)

One firmware for the bench tester (task 03a) and, later, scanning (task 03b adds `pm_scan` to the same image, so the board is flashed once).

**Not proven on hardware.** Written 2026-11-24 with no board on USB. What is tested: all logic above the pin layer, on the Mac, against a fake board (128 tests). What is not: `lib/pm_hal/src/esp32_hal.cpp` and `src/main.cpp`, which compile and link but have never run. The list of things to watch on first power-up is at the end.

Protocol: `docs/bench/protocol.md`. Pins: `docs/bench/wiring-pinmap.md`.

## Layout

| Path | Holds | Runs on the Mac |
|---|---|---|
| `lib/pm_config/` | Pins, kinematics, hard limits, the device config (flips, servo limits), servo and encoder maths | yes |
| `lib/pm_hal/` | `pm_hal.h/.cpp`: the **only** place polarity is applied. `fake_hal.*`: pretend board. `esp32_hal.*`: the real pins (FastAccelStepper, LEDC, HX711, AS5600, NVS) | all but `esp32_hal` |
| `lib/pm_proto/` | Line framing, command table, `ack` / `err`, host liveness | yes |
| `lib/pm_bench/` | The bench commands and every safety rule (bounds, stop, heartbeat, home guard, idle release, sensor timeouts) | yes |
| `lib/pm_testkit/` | A whole pretend board for tests (header only, not in the image) | yes |
| `src/main.cpp` | Wires the layers to the two USB ports | no |
| `test/` | Native tests (Unity). `test/fixtures/protocol-fixtures.json` is shared with the TypeScript side | yes |
| `scripts/make_image.py` | Post-build step: merges the image, cuts the two flash parts that skip NVS, writes the esp-web-tools manifest | |
| `image/` | `manifest.json` with its two parts `pm-boot.bin` (at 0x0) and `pm-app.bin` (at 0xE000), plus `pm-firmware.bin` (all in one, at 0x0; erases the stored settings). Committed, so flashing on the day needs no toolchain | |

Rule for anything added above `pm_hal`: say "toward phantom", "θ+", "tip out", "pressed". Never a pin level or a step sign.

## Commands

Run from the `software/` folder. The toolchain lives inside `firmware/` (`.venv` and `.platformio`, both gitignored). The path contains spaces; quoting it as below is enough, the build works in place.

| What | Command |
|---|---|
| Build for the board (also rewrites `image/`) | `PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3` |
| Tests on the Mac | `PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio test -d firmware -e native` |
| One test program, with its printout | `… pio test -d firmware -e native -f test_bench -vv` |
| Flash over USB (**not run yet: no board**) | `PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3 -t upload` |
| Serial monitor (**not run yet**) | `PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio device monitor -d firmware` then type `{"cmd":"hello"}` and Enter |

The toolchain was installed by the setup session: PlatformIO Core 6.2.0 in `firmware/.venv`. The first build downloaded the pinned platform and libraries into `firmware/.platformio` (5.2 GB on disk). On another machine the equivalent is `python3 -m venv firmware/.venv && firmware/.venv/bin/pip install platformio` (not re-run here). Telemetry is off (`pio settings set enable_telemetry No`).

A clean rebuild changes a few dozen bytes of `image/pm-firmware.bin` (the build time is stamped into it). An incremental build with unchanged sources leaves it alone.

## Flashing from the browser

`image/manifest.json` is an [esp-web-tools](https://esphome.github.io/esp-web-tools/) manifest for chip family ESP32-S3 with two parts: `pm-boot.bin` at 0x0 (boot loader and partition table, up to the NVS partition) and `pm-app.bin` at 0xE000 (boot_app0 and the app, from the end of NVS). Both are slices of the merged `pm-firmware.bin`, so the NVS partition (0x9000 to 0xE000: the stored flips and servo limits) is never written, the same areas `pio run -t upload` writes. That alone is not enough: the firmware does not speak Improv Serial, and for such a board esp-web-tools 10.5 erases the **whole chip** before writing unless the manifest sets `new_install_prompt_erase`. It is set to `true`, so the flasher asks first with an "Erase device" checkbox that starts unticked; left unticked, nothing is erased and the stored settings survive. Ticking it wipes them. The tester page serves this folder, offers a Flash firmware button, and tells the person to leave the box unticked. (Until 2026-11-24 the flag was `false`, which made every browser flash a full erase; caught by the T3b check.)

`pm-firmware.bin` alone, written at 0x0 (`esptool write-flash 0x0 image/pm-firmware.bin`), also works, but merge-bin fills the NVS gap with 0xFF, so it **erases the stored settings**. (Until 2026-11-24 the manifest pointed at this file; T3b found that and split it.)

The image is built for quad-SPI flash in DIO mode with a 4 MB layout. That boots on DevKitC-1 modules N8, N8R2, N8R8 and N16R8. An octal-flash module (N32R8V) needs a different build.

## Libraries (project rule 1)

| Need | Library | Version | Why this one |
|---|---|---|---|
| Platform | `platformio/espressif32` (Arduino-ESP32 core 3.3) | 8.0.0 | The official PlatformIO platform; released 2026-10 |
| JSON | `bblanchon/ArduinoJson` | 7.4.3 | The standard on Arduino; also builds on the Mac for tests |
| Steppers | `gin66/FastAccelStepper` | 2.0.1 | Step pulses come from hardware (MCPWM + pulse counter), so serial and I²C work in the loop cannot jitter them; ramps built in; released 2026-10. AccelStepper steps from the loop and was last released in 2022 |
| Load cell | `robtillaart/HX711` | 0.6.6 | Maintained (2026-10), has `is_ready()` so a read never has to wait. bogde/HX711 was last released in 2021 |
| Encoder | `robtillaart/AS5600` | 0.6.7 | The library the task names; exposes magnet status, AGC and `lastError()` |
| Servo | Arduino-ESP32 LEDC (`ledcAttach` / `ledcWrite`) | core | Already in the core; gives exact pulse widths and a real "not driven" state. ESP32Servo would wrap the same calls |
| Config storage | Arduino-ESP32 `Preferences` (NVS) | core | |
| RGB LED | Arduino-ESP32 `rgbLedWrite` | core | Works on any pin, so both candidate LED pins can be driven |
| Tests | Unity (`test_framework = unity`) | PlatformIO default | |

## First power-up: what has never been tried

1. **Both USB sockets.** The firmware talks on UART0 (the "UART" socket) and on the USB-Serial/JTAG ("USB" socket) at once. If one socket shows nothing, try the other and note which.
2. **EN line at boot.** `Esp32Hal::begin()` latches DRV_EN to "off" before making it an output. Check with the motors unplugged first: the driver should not be energised at any time during a reset.
3. **Servo pin at boot.** GPIO16 floats for a fraction of a second between reset and `begin()`. If the servo twitches at power-up, a 10 kΩ pull-down on the signal fixes it.
4. **Stepper step generation.** FastAccelStepper on MCPWM/PCNT with Arduino core 3.3 is the library's main path, but this build has not turned a motor.
5. **`bench.pulse` on a STEP pin** uses the library's `detachFromPin()` / `reAttachToPin()`. If a motor does not move after its STEP pin was pulsed, reset the board and report it.
6. **HX711 at 80 samples/s** needs the board's RATE pin high. `force.sps` in the `io` stream shows the real rate (10 means the pin is low).
7. **I²C on a long cable** runs at 100 kHz with the chip's internal pull-ups plus whatever the AS5600 board carries.
8. **RGB LED pin.** GPIO48 and GPIO38 are both driven for "identify".
