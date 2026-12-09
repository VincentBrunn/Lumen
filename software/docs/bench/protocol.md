# Bench protocol (firmware 0.1.0, protocol 1)

The single written source for how the bench tester page talks to the ESP32-S3. It extends the draft in `docs/data-model.md` (hello, stop and the JSON-lines framing are kept; ids, acks and the `bench.` / `cfg.` commands are new).

**Not proven on hardware.** Written 2026-11-24 with no board on USB. The logic is unit-tested on the Mac against a fake board (`firmware/test/`, 128 tests). The pin-level side (`firmware/lib/pm_hal/src/esp32_hal.cpp`) compiles but has never run.

Machine-checked copy of the examples: `firmware/test/fixtures/protocol-fixtures.json`. The firmware native tests and the TypeScript tests both load that file. If this document and the fixtures disagree, the fixtures win and this document has a bug.

## 1. Link

- Newline-delimited JSON, UTF-8, **115200 baud**, one object per line, `\n` ends a line (`\r` is ignored, blank lines are ignored).
- Either USB-C socket on the DevKitC-1 works. The firmware listens and answers on both: the "UART" socket (CP2102N bridge) and the "USB" socket (the chip's own USB-Serial/JTAG).
- On the UART socket the chip's boot loader prints a few lines of plain text after a reset. **Ignore every line that does not parse as a JSON object.**
- Opening the port can reset the board (DTR/RTS on the bridge). After a reset the firmware sends `{"ev":"boot",…}`. A reset is always safe: the board boots with everything off.
- Longest accepted command line: 512 bytes. A longer line is dropped whole and answered with `too_long`.

## 2. Commands and replies

Host → device: `{"cmd":"<name>","id":<n>, …arguments}`.

- `id` is a whole number, 0 to 4294967295, chosen by the host. It comes back on every reply that belongs to the command.
- `id` is required on every command **except `hello` and `stop`**, which also run without one (or with a broken one) and then answer with `"id":null`. A stop is never refused.

Device → host, for every command, exactly one of:

```json
{"ev":"ack","id":7,"ok":true}
{"ev":"err","id":7,"code":"out_of_range","msg":"one advance command moves more than 0 and at most 10 mm"}
```

- Data events that answer the command (`hello`, `cfg`, `io`, `pins`) come **before** its `ack`, with the same `id`.
- For commands that take time (a move, a tare, a scan, identify, a pulse) the `ack` means **accepted and started**. The result comes later as its own event with the same `id`: `done`, `stopped`, `tare`, `i2c`, or `error`.
- `msg` is for people and may change. Programs match on `code`.

### Error codes (`err`)

| code | Meaning |
|---|---|
| `bad_json` | The line is not one JSON object. `id` is null |
| `too_long` | Line over 512 bytes, dropped. `id` is null |
| `bad_cmd` | No `cmd`, or it is not a string |
| `unknown_cmd` | No such command |
| `bad_id` | `id` missing or not a whole number ≥ 0. Reply `id` is null |
| `bad_arg` | An argument is missing or has the wrong type |
| `out_of_range` | A number is outside its limit (step size, speed, servo pulse, watch rate) |
| `unknown_key` | `cfg.set` with a key that does not exist |
| `busy` | Something is still running. Commands are refused, never queued |
| `home_pressed` | Advance "away" refused: the home input reads pressed |
| `wind_limit` | Rotation refused: it would pass ±370° from the start |
| `servo_limit` | The servo is already at that limit |
| `not_attached` | Servo command before `bench.servo.attach` |
| `not_ready` | `bench.tare` while the HX711 gives no samples |
| `debug_off` | `bench.pulse` without debug mode |
| `bad_pin` | `bench.pulse` on a pin that may not be pulsed |
| `store` | Writing or erasing the stored config failed |
| `fault` | The firmware could not take over a pin |

## 3. Safety behaviour (what the page can rely on)

1. **Boot:** drivers off (for the stored `invert.enable`), servo gets no pulses, nothing moves.
2. **Bounded:** one advance command ≤ 10 mm at ≤ 5 mm/s; one rotation command ≤ 45° at ≤ 30°/s; one servo command ≤ 5°. Out-of-range is refused, not trimmed. Motors accelerate and decelerate. The servo moves at about 30°/s.
3. **Stop** (`{"cmd":"stop"}`) acts inside the command handler: step generation stops, the drivers are released, the servo stops getting pulses, a pin pulse ends. Then it is acknowledged.
4. **Heartbeat:** if no well-formed JSON line arrives for **2 s** while anything is energised, the firmware does the same as stop (reason `heartbeat`) and turns the `io` stream and debug mode off. The page must send something (a `ping`) at least every second while connected. A closed port is noticed this way: the serial bridge gives the chip no "closed" signal.
5. **Home guard (advance):** "away" is refused while the home input reads pressed. Any advance move, in either direction, stops (reason `home`) the moment the input becomes pressed during it. (If the motor turns out to be reversed, "toward" would really run into the home end; this catches that.) A broken switch wire reads pressed.
6. **Idle:** energised but nothing moving for **30 s** → everything is released (`released`, reason `idle`).
7. **One thing at a time:** a motion command while another motion runs gets `busy`.
8. **Rotation wind guard:** the net rotation since power-up or `bench.zero` stays within ±370° (no slip ring).
9. **Sensors never block:** a missing HX711 or AS5600, or a stuck I²C bus, raises one `error` event and the loop keeps running.

## 4. Command reference

Direction words are fixed to the machine, never to a viewpoint: `toward` / `away` (from the phantom), `plus` / `minus` (θ of `docs/data-model.md`), `out` / `in` (tip toward the wall / back in).

### Link

| Command | Arguments | Replies |
|---|---|---|
| `hello` | none (`id` optional) | `{"ev":"hello","id":1,"fw":"0.1.0","proto":1,"mode":"bench","board":"esp32-s3","reset":"poweron","uptime":5123}` then `ack` |
| `ping` | none | `ack`. Use as the heartbeat |
| `stop` | none (`id` optional) | one `stopped` per thing that was running, then `ack` |

`reset` is why the chip last restarted: `poweron`, `external`, `software`, `panic`, `watchdog`, `brownout`, `usb`, `jtag`, `deepsleep`, `unknown`. A `brownout` after energising the motors points at the supply.

### Config (`cfg.`)

The config lives in RAM and applies at once. `cfg.save` writes it to flash (NVS); it then survives power cycles **and a reflash** (`pio run -t upload`, or the browser flasher with "Erase device" left unticked).

| Command | Arguments | Replies |
|---|---|---|
| `cfg.get` | none | `cfg`, `ack` |
| `cfg.set` | `key` (string), `value` | `cfg`, `ack`. `busy` while anything moves |
| `cfg.save` | none | `cfg` (with `saved:true`), `ack`. `busy` while anything moves |
| `cfg.reset` | none | defaults in RAM **and** flash; drivers and servo released; `cfg`, `ack`. `busy` while anything moves |

```json
{"ev":"cfg","id":4,"saved":true,"cfg":{"v":1,
  "invert":{"enable":false,"advDir":false,"rotDir":false,"servo":false,"advHome":false,"rotHome":false,"force":false,"depth":false},
  "servo":{"minUs":600,"maxUs":2400,"startUs":1500,"inSet":false,"outSet":false}}}
```

`saved` is true when RAM and flash hold the same values.

| Key | Type | Default | Meaning when `true` / notes |
|---|---|---|---|
| `invert.enable` | bool | false | Drivers energise on EN **high** (default: low, as the A4988 wants) |
| `invert.advDir` | bool | false | Advance motor is reversed |
| `invert.rotDir` | bool | false | Rotation motor is reversed |
| `invert.servo` | bool | false | Servo is reversed: pulses are mirrored about 1500 µs |
| `invert.advHome` | bool | false | Advance home reads pressed when the pin is **low** (default: high) |
| `invert.rotHome` | bool | false | Rotation home reads active when the pin is **low** (default: high) |
| `invert.force` | bool | false | Load cell counts fall when pushed |
| `invert.depth` | bool | false | Encoder counts fall as the tip goes out |
| `servo.minUs` | whole number | 600 | Smallest **physical** pulse. 600 to 2400, and `minUs + 50 ≤ maxUs` |
| `servo.maxUs` | whole number | 2400 | Largest **physical** pulse. Same rule |
| `servo.startUs` | whole number | 1500 | Physical pulse of the first `bench.servo.attach` |
| `servo.inSet`, `servo.outSet` | bool | false | Set by `bench.servo.mark`: that limit was found on the bench |

Which physical limit is "out": `outLimit = invert.servo ? minUs : maxUs`; "in" is the other one.

Side effects of `cfg.set`: changing `invert.enable` puts the EN line to "off" for the new polarity; changing `invert.servo`, `servo.minUs` or `servo.maxUs` lets go of the servo (attach again); changing a home flag does not count as a press.

### State

| Command | Arguments | Replies |
|---|---|---|
| `bench.read` | none | one `io` with the `id`, then `ack` |
| `bench.watch` | `on` (bool), `hz` (1 to 20, default 10) | `ack`; then `io` events without `id` at that rate until `on:false` or a heartbeat loss |

```json
{"ev":"io","t":15234,"en":false,
 "adv":{"mm":0,"mv":false},
 "rot":{"deg":0,"mv":false},
 "servo":{"on":false,"us":1500,"mv":false,"at":""},
 "advHome":{"raw":0,"on":false,"n":0},
 "rotHome":{"raw":0,"on":false,"n":0},
 "force":{"ok":true,"raw":84000,"val":84000,"noise":35,"sps":80,"rail":false},
 "depth":{"ok":true,"mag":"ok","raw":1000,"deg":0,"agc":64}}
```

| Field | Meaning |
|---|---|
| `t` | ms since boot |
| `en` | Drivers energised |
| `adv.mm`, `rot.deg` | Net travel since power-up or `bench.zero`: + is toward the phantom / θ+. **Not homed positions** |
| `adv.mv`, `rot.mv` | A move is running |
| `servo.on` | Pulses are being sent |
| `servo.us` | Physical pulse width now (or the last one, when off) |
| `servo.mv` | Still slewing to the commanded position |
| `servo.at` | `"out"` or `"in"` when sitting on that limit, else `""` |
| `advHome.raw`, `rotHome.raw` | Pin level, 0 or 1 |
| `advHome.on`, `rotHome.on` | Pressed / vane in slot, after the invert flag |
| `advHome.n`, `rotHome.n` | Presses seen (5 ms debounce) since power-up or `bench.zero` |
| `force.ok` | A sample arrived within 500 ms |
| `force.raw` | Last HX711 reading, as read |
| `force.val` | `(raw − tare)`, sign-corrected: **rises when the tip is pushed** |
| `force.noise` | Peak-to-peak of the last 16 samples, counts |
| `force.sps` | Samples in the last full second |
| `force.rail` | Reading is at ±full scale (wiring or a floating input) |
| `depth.ok` | The AS5600 answered the last poll |
| `depth.mag` | `ok`, `weak` (too far), `strong` (too close), `none` |
| `depth.raw` | Raw angle 0 to 4095 |
| `depth.deg` | Unwrapped angle since power-up or `bench.zero`, sign-corrected: **rises as the tip goes out** |
| `depth.agc` | AS5600 gain (AGC). The chip runs on 3.3 V here, so the range is 0 to 128 (0 to 255 only on a 5 V supply): about 64 is a well-placed magnet, 128 a weak or missing one |
| `pulse` | Only while a pin is being pulsed: its GPIO |
| `pins` | Only in debug mode: `{"4":0,"5":0,"6":1,…}`, level per assigned GPIO |

`io` stream events are the only ones the firmware may drop (when the USB buffer is full). Replies are never dropped.

### Board

| Command | Arguments | Replies |
|---|---|---|
| `bench.identify` | none | `ack`; the RGB LED blinks white 5 times in 3 s; then `{"ev":"done","id":1,"what":"identify"}` |
| `bench.i2c.scan` | none | `ack`; then `{"ev":"i2c","id":2,"bus":"ok","found":[54]}` |

The LED is on GPIO48 (DevKitC-1 v1.0) or GPIO38 (v1.1). The firmware drives both, so it blinks on either board.
`found` lists 7-bit addresses as numbers (54 = 0x36, the AS5600). `bus` is `"stuck"` when the transactions time out (SDA or SCL held low); the scan then stops after two tries.

### Drivers and motors

| Command | Arguments | Replies |
|---|---|---|
| `bench.enable` | `on` (bool) | `ack`. Energises or releases both drivers (one EN line). `busy` while a motor moves (use `stop`) or a pin is pulsed |
| `bench.adv` | `dir`: `"toward"` or `"away"`; `mm`: > 0, ≤ 10; `speed` (optional, mm/s, > 0, ≤ 5, default 2) | `ack`; then `{"ev":"done","id":3,"what":"adv","moved":1}` |
| `bench.rot` | `dir`: `"plus"` or `"minus"`; `deg`: > 0, ≤ 45; `speed` (optional, °/s, > 0, ≤ 30, default 15) | `ack`; then `{"ev":"done","id":4,"what":"rot","moved":15}` |
| `bench.zero` | none | `ack`. Zeroes `adv.mm`, `rot.deg`, `depth.deg` and both press counters. This is how you tell the firmware "the cable is unwound here". `busy` while anything moves |

- A move energises the drivers itself (and waits 5 ms before the first step). They stay energised afterwards, holding position, until `stop`, `bench.enable off`, the heartbeat or the 30 s idle timer.
- `moved` is the signed distance travelled, counted in motor steps and given in mm or degrees (+ toward / θ+). It is what the firmware stepped, not a measurement. Rotation is quantised to 0.028° per microstep, so `moved` can differ from the request by that much.
- If a move is cut short: `{"ev":"stopped","id":3,"reason":"stop|heartbeat|home","what":"adv","moved":0.37}`.
- If the step generator refuses: `{"ev":"error","id":3,"code":"stepper_fault","what":"adv",…}`.

### Servo

| Command | Arguments | Replies |
|---|---|---|
| `bench.servo.attach` | `us` (optional, physical, 600 to 2400) | `{"ev":"ack","id":5,"ok":true,"us":1500}` |
| `bench.servo` | `dir`: `"out"` or `"in"`; `deg`: > 0, ≤ 5 | `ack`; then `{"ev":"done","id":6,"what":"servo","us":1550}` |
| `bench.servo.mark` | `limit`: `"out"` or `"in"` | `cfg`, `ack`. The current position becomes that limit |
| `bench.servo.clear` | none | `cfg`, `ack`. Limits back to 600 and 2400, `inSet` and `outSet` false |
| `bench.servo.release` | none | `ack`. Stops the pulses |

- **Attach is explicit, on purpose.** A hobby servo jumps at full speed to the first pulse it gets, from wherever the rack sits. `bench.servo.attach` is that jump, and only that. It starts at `us` if given, else at the last position this session, else at `servo.startUs`, always inside the limits. The page should warn before sending it. Attaching an attached servo is a no-op; with `us` it gets `busy` (release first), because jumping a live servo would skip the slew limit. `bench.servo` before an attach gets `not_attached`.
- 1° is taken as 10 µs (estimate for the MG90S, not measured).
- A step that would pass a limit ends on the limit. A step from the limit gets `servo_limit`.
- The limits are in force as soon as they are marked; `cfg.save` makes them permanent.

### Load cell

| Command | Arguments | Replies |
|---|---|---|
| `bench.tare` | none | `ack`; then `{"ev":"tare","id":7,"offset":84000,"n":16}` (mean of 16 samples), or `{"ev":"error","id":7,"part":"force","code":"tare_timeout",…}` |

### Debug mode

| Command | Arguments | Replies |
|---|---|---|
| `bench.debug` | `on` (bool) | `ack`. On: `io` carries `pins`, and `bench.pulse` is allowed. Off: ends a running pulse |
| `bench.pins` | none | `pins` (table below with live levels), `ack` |
| `bench.pulse` | `gpio`, `on` (bool) | `ack`. `on:true` toggles that pin at **1 Hz** (0.5 s high, 0.5 s low). `on:false` ends it (`gpio` not needed) |

```json
{"ev":"pins","id":8,"pins":[{"gpio":4,"net":"ADV_STEP","dir":"out","pulse":true,"level":0}, …]}
```

Only the 12 assigned pins exist for these commands, in this order:

| GPIO | Net | dir | Can be pulsed |
|---|---|---|---|
| 4 | ADV_STEP | out | yes |
| 5 | ADV_DIR | out | yes |
| 6 | DRV_EN | out | yes (the motors lock and release once a second) |
| 7 | ROT_STEP | out | yes |
| 15 | ROT_DIR | out | yes |
| 16 | SERVO_PWM | out | **no**: a 0.5 s pulse would drive the servo hard to one end. To trace this wire, attach the servo: a meter then reads about 0.25 V DC on the signal |
| 18 | ROT_HOME | in | no |
| 8 | I2C_SDA | bidir | no (shared bus) |
| 9 | I2C_SCL | bidir | no |
| 12 | HX_DOUT | in | no |
| 13 | HX_SCK | out | yes (the HX711 sleeps while its clock is high; `force.ok` is false during the pulse, with no error event) |
| 14 | ADV_HOME | in | no |

Pulse rules: debug mode must be on (`debug_off`); the drivers must be released and nothing moving (`busy`); one pin at a time (`busy`); while a pulse runs, motion commands and `bench.enable` get `busy`. A pulse ends by `on:false`, `bench.debug off`, `stop`, the heartbeat, or by itself after 60 s. The end is reported as `{"ev":"done","id":<id of the pulse command>,"reason":"off|timeout","what":"pulse","gpio":5}` or `{"ev":"stopped",…,"reason":"stop|heartbeat",…}`.

`level` and `pins` show the instantaneous pin level. For STEP and the servo signal, whose pulses are microseconds wide, that is almost always 0.

## 5. Events the device sends on its own

| Event | When |
|---|---|
| `{"ev":"boot","fw":"0.1.0","proto":1,"mode":"bench","reset":"poweron"}` | Once after every reset |
| `{"ev":"io",…}` | While a watch is on |
| `{"ev":"done","id":n,"what":"adv\|rot\|servo\|identify\|pulse",…}` | A started action finished |
| `{"ev":"stopped","id":n,"reason":"stop\|heartbeat\|home","what":"adv\|rot\|servo\|pulse",…}` | A started action was cut short |
| `{"ev":"released","reason":"idle\|heartbeat"}` | The firmware de-energised everything by itself |
| `{"ev":"error","part":"force","code":"hx711_not_ready","msg":"…"}` | The HX711 gave no sample for 500 ms. Sent once per outage |
| `{"ev":"error","part":"depth","code":"as5600_missing","msg":"…"}` | No answer at 0x36. Once per outage |
| `{"ev":"error","part":"depth","code":"i2c_bus","msg":"…"}` | I²C timeouts (bus stuck). Once per outage |
| `{"ev":"recovered","part":"force\|depth"}` | That part works again |
| `{"ev":"error","id":n,"code":"stepper_fault\|tare_timeout",…}` | A started action failed |

Errors that happen before the page connects are not replayed. The `ok` flags in `io` always show the present truth.

## 6. Fixtures (`firmware/test/fixtures/protocol-fixtures.json`)

Both sides run every case in this file against their board model: the firmware against the real `pm_proto` + `pm_bench` on `FakeHal`, the TypeScript side against `SimBoard`.

```json
{
  "format": 1, "fw": "0.1.0", "proto": 1, "boot_ms": 100,
  "commands": ["hello", "ping", "…"],
  "default_cfg": { "…": "…" },
  "cases": [
    { "name": "…",
      "init": { "adv_home_raw": true },
      "steps": [
        { "send": {"cmd":"bench.adv","id":1,"dir":"toward","mm":1}, "wait_ms": 1000,
          "expect": [ {"ev":"ack","id":1,"ok":true}, {"ev":"done","id":1,"what":"adv","moved":1} ],
          "never": [ {"ev":"err"} ] }
      ] }
  ]
}
```

Rules for a runner:

1. **Each case starts from a fresh board:** default config, nothing stored, the *bench default state* below, then the `init` knobs, then boot, then `boot_ms` of time. Events from the boot window are discarded.
2. **A step** applies its `set` knobs (if any), sends its line (`send` as one JSON line, or `raw` as literal text), then lets `wait_ms` pass (default 0) **with no traffic from the host**. With `repeat: N` it does that N times. A step may have only `set`.
3. **`expect`:** each pattern must match an event emitted during the step, in the listed order. Other events may come between them.
4. **`never`:** no event of the step may match any of these patterns.
5. **Pattern matching:** an object matches when every key in the pattern exists in the event and matches (extra keys in the event are fine). `"*"` matches any value, but the key must exist. Numbers match within **0.02**. Arrays must have the same length and match element by element. `null` matches only `null`.
6. With `wait_ms: 0` a step may rely only on what the command handler emits at once (acks, errors, data events, `stopped` on a stop).
7. `commands` must equal the board's command table, and `default_cfg` its default config. Every command appears in at least one case; so does every error code except `store` and `fault`.

Because nothing is sent during a wait, any single wait over 2000 ms trips the heartbeat. The cases use that on purpose in a few places and keep under it everywhere else.

### Bench default state (what `FakeHal` and `SimBoard` must both model)

- Every part present and working. Both home pins low. Net positions 0.
- HX711: one sample about every 12.5 ms (80 per second), raw value exactly **84000**, no noise.
- AS5600: present at 0x36, raw angle **1000**, magnet status `ok`.
- Steppers reach the commanded distance in about `distance / speed` (the fake uses constant speed; a model with the firmware's acceleration is also inside every wait in the file). Advance acceleration 20 mm/s², rotation 120°/s².
- Servo: 10 µs per degree, 300 µs/s.

### Knobs (`init` and `set`)

| Knob | Value | Models |
|---|---|---|
| `adv_home_raw` | bool | Level on GPIO14 (true = switch pressed, or its wire broken) |
| `rot_home_raw` | bool | Level on GPIO18 |
| `as5600_missing` | bool | The encoder does not answer |
| `i2c_stuck` | bool | Every I²C transaction times out |
| `hx711_not_ready` | bool | DOUT never goes low |
| `hx_raw` | whole number | The raw value the HX711 returns from now on |
| `as5600_raw` | 0 to 4095 | The encoder's raw angle |
| `as5600_magnet` | `"ok"`, `"weak"`, `"strong"`, `"none"` | The magnet status bits |

## 7. Differences from the draft in `docs/data-model.md`

Kept: JSON lines at 115200, `{"cmd":"hello"}` and `{"cmd":"stop"}` still work with no id, `fw` in the hello reply.
New here: `id` on commands with `ack` / `err` replies; `bench.*` and `cfg.*`; `boot`, `io`, `done`, `stopped`, `released`, `recovered`; `error` now carries `part`.
Not in this firmware yet (task 03b adds them to the same firmware): `home`, `jog`, `move`, `tare` (scan side), `press`, `status`, `s`, `press_done`.
