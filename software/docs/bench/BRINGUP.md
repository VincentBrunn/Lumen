# Bring-up guide: the bench tester, card by card

For the first power-up of the V1 machine with the bench tester page (`ui/tester`). Print it and keep it next to the machine. It follows the page card for card: the card names, button labels and verdict words below are the ones on the screen. `ui/tester/test/guide.test.ts` checks that against the page's own tables, so if the page changes, that test fails until this guide is updated too.

**Not proven on hardware.** The firmware and the page were written and tested on 2026-11-24/25 with no board on USB. They passed 128 firmware tests on the Mac, 132 unit tests and an 84-test end-to-end run against a simulated board. Nothing has turned a real motor yet. Keep a hand near the 12 V switch the first time each part moves.

Pins and parts are from the wiring page, sheet E-1 rev B, with the rev C driver board (12/3): no R2–R5, C5 or D1; the driver logic reaches the ESP32 by eight jumpers from the jumper rows and J5. GPIOs are unchanged (snapshot: `docs/bench/wiring-pinmap.md`).

---

## 0. Before you start

### What you need
- The MacBook with **Chrome**. Web Serial, which the page uses to talk to the board, is not in Safari or Firefox.
- A USB-C **data** cable. Some cables only charge.
- A multimeter, a small screwdriver for the Vref trimmers, and a piece of black card or a coin for the slot sensor.
- The 12 V supply, with its switch where you can reach it.

### Four rules for the whole session
1. **Switch 12 V off before you plug or unplug a motor, fit a jumper, or re-seat a connector on U2 or U3.** Pressing Release on the page is not enough: an A4988 can be destroyed when a motor is connected or disconnected while 12 V is on. Metering with 12 V on is fine.
2. **Stop all** (the red button at the top right, or the `Esc` key anywhere on the page) stops every motion at once, releases both drivers and stops the servo pulses. The board also stops by itself if the page goes quiet for 2 s, and it releases the motors after 30 s with nothing moving.
3. Every move is small and slow on purpose: at most 10 mm at 5 mm/s on advance, 45° at 30°/s on rotation, 5° per servo step.
4. A card is never "done" until you give it a verdict. The page can suggest one for the sensors, but you choose.

### Start the tester
From the repository root in Terminal:

```sh
npm install        # once, or after pulling new code
npm run tester
```

Open **http://localhost:5300** in Chrome. The page opens on the **Simulated board**: the firmware runs inside the page on a pretend bench and nothing touches hardware. Use it to practise. The **Simulated bench** panel ("Simulated bench: break a part, see what you would feel") breaks any part on purpose so you can see that card's Diagnose panel. To stop the tester, press `Ctrl+C` in Terminal.

### Put the firmware on the board
The board needs the bench firmware (version **0.1.0**, protocol 1) once. The same firmware will also do the scans later (task 03b), so the direction fixes you make today carry over.

**From the page (no toolchain needed):**
1. Plug the board into the Mac with a data cable. Either USB-C socket works.
2. Press **Flash** in the top bar. The **Flash firmware** dialog checks the image and shows its parts.
3. If the page is connected over USB, press **Disconnect** in the dialog first: only one program can hold the port.
4. Press **Choose the port and flash** and pick the board's port: "CP2102N" (the UART socket) or "USB JTAG/serial debug unit" (the USB socket).
5. **Leave "Erase device" unticked** and press Next. Ticking it wipes the stored direction fixes and servo limits.
6. If it cannot connect: hold **BOOT**, tap **RESET**, let go of BOOT, and try again.
7. When it says it is done, choose **USB** in the top bar and press **Connect**.

**From Terminal (fallback):** close the tester's USB connection first, then run from the repository root:

```sh
PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3 -t upload
```

PlatformIO picks the port by itself. With no board plugged in it picks `/dev/cu.Bluetooth-Incoming-Port` and fails with "Failed to connect to ESP32-S3: No serial data received" (this is what happened when the command was tried on 2026-11-25). If it picks the wrong port with the board plugged in, list the ports and name the right one:

```sh
PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio device list
```

then add `--upload-port /dev/cu.usbmodem…` (or `/dev/cu.usbserial-…`) to the upload command.

### Connect
In the top bar, switch from **Simulated board** to **USB** and press **Connect** (Chrome asks which port). The line under it should read **Connected · firmware 0.1.0, reset: …**. If it says **Not connected** or **Connection lost**, press **Connect** or **Reconnect**. Opening the UART socket resets the board; that is normal and safe (it boots with everything off).

If the page never connects, look at what the board prints. Close the page's connection, then:

```sh
PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio device monitor -d firmware
```

Opening the monitor on the UART socket resets the board, so a `{"ev":"boot",…}` line (after some boot-loader text) is a good sign by itself. Type `{"cmd":"hello"}` (it is not echoed) and press Enter. A working board answers with a line starting `{"ev":"hello"` that contains `"fw":"0.1.0"`, then `{"ev":"ack","id":null,"ok":true}`. Quit with `Ctrl+C`. If the monitor opens the wrong port, add `-p /dev/cu.usbmodem…`.

---

## 1. How the page works

### The top bar
- **Simulated board / USB** and **Connect**: which board, and the link state with firmware version and the last reset reason.
- The **summary chip**, e.g. "5 of 11 checked · 1 reversed · 1 no response". It can also count "to re-test" and "needs attention".
- **Debug**: the raw pin view (section 3). Off by default.
- **Flash**: the firmware dialog above.
- **Findings**: **Export findings (JSON)**, **Import findings…**, **Clear all verdicts and notes…** (section 4).
- **Settings** (the gear): the two rotation phrases (card 5).
- Theme: Light, Dark or Match system.
- **Stop all** (also `Esc`).

On the left, **Bring-up order** lists the 11 cards with their status; click one to jump to it.

### Every card
Name and number, the part and its pins in small text, one or two sentences on what to do, the buttons, the live readings, the **verdict** buttons, a **Note** field, and a **status chip**. The chip always pairs a colour with an icon and a word:

| Status chip | Means |
|---|---|
| **Not checked** | No verdict yet |
| **OK** | Works as labelled |
| **Reversed** | Works, but the wrong way round. A software fix is offered |
| **No response** | Nothing happened. The Diagnose panel opens |
| **Fix applied: re-test** | A fix is saved on the board; test the card again |
| **Stopped** | Card 11 only: the run stopped, with the reason saved |

Card 2 has its own chip: "3 of 10 entered", "1 out of range", or OK when all ten lines are in range.

### When a part is reversed
1. Choose the card's "reversed" verdict (e.g. **Went the other way**).
2. The card shows **Fix in software: …**, the setting it changes (e.g. `invert.advDir`), and the wiring alternative in small text. Press **Apply fix**. The page sets the flag on the board and saves it there (it survives power-off and a reflash with "Erase device" unticked). Scans use the same flag.
3. The chip turns **Fix applied: re-test**. The "as labelled" button stays locked until you test the card again.
4. Test again. If it now goes the labelled way, choose the "as labelled" verdict: the chip turns **OK**.

If the fix made it worse, choose the reversed verdict again: Apply fix then flips the flag back. On cards 4 and 5 the travel count is re-read with the new direction after a fix, so it may change sign. That is expected, not a jump.

### When a part does nothing
Choose the card's "no response" verdict (e.g. **Didn't move**). The **Diagnose** panel opens under the card: the likely causes, most likely first, each with why it gives this symptom and what to check. The order follows what the page reads live: a cause the readings point at moves up with "The page sees: …", one they rule out drops to the bottom with the reason. For the motors, the servo and the enable line the page cannot feel the shaft, so the panel first asks what you noticed; answer it and the causes that fit move up. Some causes have a helper button (open debug mode on the right pin, run the I²C scan, open the Flash dialog, go to another card). Fix the cause, test again, and give the new verdict.

---

## 2. The session, in order

The page lists the cards in the wiring page's bring-up order, but some cards are done at more than one power stage. This is the order to work in:

| Stage | Power | Cards |
|---|---|---|
| Cold checks | Nothing powered | Card 2: the three rails and the four coil pairs |
| Buck alone | 12 V to the buck only, no load | Card 2: buck output |
| ESP32 on USB only | USB only, 12 V off | Flash, connect, card 1 |
| Drivers | Motors unplugged, 12 V on | Card 2: both Vref lines. Then 12 V off, plug the motors in, 12 V on, card 3 |
| Axes | 12 V on | Card 4, card 7, card 5, card 8 |
| Servo | 12 V on (the buck feeds the servo) | Card 6 |
| Encoder | 12 V on | Card 10 (uses the servo from card 6) |
| Load cell | 12 V on | Card 9 |
| All together | 12 V on | Card 11 |

When you finish, **Export findings** (section 4).

---

## Card 1: Board and link
*ESP32-S3-DevKitC-1; RGB LED on GPIO48 or GPIO38; I²C on GPIO8 / 9.* USB only, 12 V off.

**Do:** press **Identify (blink LED)** and watch the board. Then press **I²C scan**.
**Should happen:** the RGB LED next to the USB sockets blinks white five times. The scan reports "Found 0x36. 0x36 is the AS5600 encoder." The card also shows the firmware (0.1.0, protocol 1, esp32-s3), the last reset reason (usually poweron, external or usb; **brownout** points at the supply, **panic** or **watchdog** at the firmware: note it) and the time since boot.

| You see | Choose | Means |
|---|---|---|
| Five white blinks | **Blinks** | The board runs the firmware and hears the page |
| No blink | **Nothing** | Diagnose opens |

No "reversed" verdict on this card. If the scan finds nothing or a stuck bus, carry on and fix it on card 10.

**Diagnose (Nothing):**
1. **No link to the board.** Use a data cable; try the other socket; close any other program holding the port (Arduino serial monitor, `pio device monitor`); Connect.
2. **Other firmware on the board, or none.** Flash from the page, then connect again.
3. **No RGB LED where the firmware drives it.** The firmware drives both GPIO48 (v1.0) and GPIO38 (v1.1); some clones have none. If the link and firmware are fine, say so in the note and judge the card by the firmware version.
4. **The board resets on weak power.** USB straight into the Mac, not a hub; rev C has no D1 (the DevKit's own diode keeps USB and the buck apart); with 12 V off, pull the J5 5V jumper so USB is not also feeding the servo and HX711.

## Card 2: Meter checks
*Multimeter, nothing powered except where a line says so.*

Type each reading as the meter shows it. "OL" counts as no short; type "1.2k" for 1200 Ω; a comma works as a decimal point. Each line shows **In range**, **Out of range**, **Not a number** or **Not entered**.

| Line | When | Expected |
|---|---|---|
| 12 V rail to GND | Power off, meter on Ω | over 100 Ω (no short) |
| 5 V rail to GND | Power off, meter on Ω | over 100 Ω (no short) |
| 3V3 rail to GND | Power off, meter on Ω | over 100 Ω (no short) |
| Advance motor, coil pair A | 12 V off, motor unplugged, per pair | 1 to 5 Ω |
| Advance motor, coil pair B | same | 1 to 5 Ω |
| Rotation motor, coil pair A | same | 1 to 5 Ω |
| Rotation motor, coil pair B | same | 1 to 5 Ω |
| Buck output | Buck alone on 12 V, no load | 5.20 V (5.10 to 5.30) |
| Vref, advance driver (U2) | Motors unplugged, 12 V on | 0.80 V (0.75 to 0.85) |
| Vref, rotation driver (U3) | Motors unplugged, 12 V on | 0.80 V (0.75 to 0.85) |

**What an out-of-range line means:**
- A rail under 100 Ω: a short or a part fitted backwards. Find it before any power goes on.
- A coil pair at OL: you are measuring across two different coils, or a coil is open. Find the two wires that read 1 to 5 Ω; they are one coil (needed again on cards 4 and 5).
- Buck off 5.20 V: turn its trimmer, no load attached.
- Vref off 0.80 V: turn the driver's trimmer slowly (0.80 V is about 1.0 A on R100 boards). Switch 12 V off before plugging the motors back in.

This card has no verdict buttons; its chip turns OK when all ten lines are in range. The ranges for rails, buck and Vref are assumptions (coils are from the spec); see the decisions file.

## Card 3: Driver enable
*U2 and U3 A4988; DRV_EN on GPIO6 (both drivers); 12 V on.* Motors plugged in (12 V off while you plug them).

**Do:** press **Energise both motors**, then try to turn each motor shaft by hand. Press **Release** and try again.
**Should happen:** energised, both shafts resist turning; released, both turn freely. The card shows what the board thinks ("The board says the drivers are Energised / Released") and the EN line polarity (Active low is the A4988 default). The board releases the motors by itself after 30 s with nothing moving.

| You feel | Choose | Means | Fix |
|---|---|---|---|
| Lock when energised, free when released | **Shafts lock** | Works | |
| Free when energised, lock when released | **Locks when released** | EN polarity is the other way | `invert.enable`: energise the drivers on EN high instead of low. No wiring fix: the A4988 EN input is active-low; check the EN jumper sits in an EN socket of the jumper row |
| Never lock | **Never locks** | Diagnose opens | |

**Diagnose (Never locks).** First it asks "What did you feel after Energise?": **Neither shaft locks** / **One locks, the other doesn't**. Then:
1. **No 12 V at the drivers.** Energise, meter VMOT to GND on U2 and U3: about 12 V. Check the switch, the jack, the 100 µF capacitor at each driver.
2. **The EN line does not reach the drivers.** Meter EN at each driver: 0 V energised, about 3.3 V released. Debug mode can pulse GPIO6 at 1 Hz: the shafts lock and free once a second.
3. **RST not tied to SLP.** RST should read 3.3 V like SLP. With 12 V off, fit the jumper or a wire.
4. **No logic power on a driver.** VDD to GND: 3.3 V; its GND goes to the ESP32's ground.
5. **Current limit set near zero.** Vref on each trimmer: 0.80 V (card 2).
6. **That motor is unplugged, or a coil is open.** 12 V off, unplug, meter each pair (card 2), re-seat before 12 V goes back on.

## Card 4: Advance motor
*M1 NEMA 17 + T8 lead screw; U2; STEP GPIO4, DIR GPIO5.*

**Before the first move:** with 12 V off, turn the coupler by hand so the carriage sits roughly mid-travel. A move the wrong way then cannot hit an end.
**Do:** choose a step size (**1**, **5** or **10 mm**; start with 1) and press **Toward phantom**. Then **Away from phantom**.
**Should happen:** the carriage moves toward the phantom by that much at 2 mm/s, then back. The card shows the net travel since power-up (+ is toward the phantom; counted in motor steps, not measured), whether the carriage is moving, and the home switch state. The board refuses "away" while the home switch reads pressed, and any advance move stops the moment the switch becomes pressed. If that happens on a "toward" move, the motor is probably reversed (the home switch is assumed to be at the "away" end).

| You see | Choose | Means | Fix |
|---|---|---|---|
| Moved toward the phantom | **As labelled** | Works | |
| Moved away from the phantom | **Went the other way** | Motor direction reversed | `invert.advDir`: flip the advance motor direction. Or, with the 12 V supply off, swap one coil pair at the motor connector (A+ with A−) |
| Did not move | **Didn't move** | Diagnose opens | |

**Diagnose (Didn't move).** First it asks "What did the motor do when you pressed the button?": **Buzzed or jittered, didn't turn** / **Nothing; the shaft turns freely by hand** / **Nothing; the shaft is held firm** / **The motor turned, the carriage didn't**. Then:
1. **Coil pairs split across the connector** (buzzes). 12 V off; find the pairs with the meter; one pair on 1A/1B, the other on 2A/2B. On a 4-pin plug, usually swap the two middle wires. No software fix.
2. **Motor unplugged, or a coil open** (shaft free). 12 V off; meter both pairs at the plug (card 2); re-seat at U2 and at the motor.
3. **The driver is not energised** (shaft free). Do card 3 first. Ruled out when card 3 is OK.
4. **Current limit too low** (weak hold, faint hum). 12 V off, motors unplugged, 12 V on, meter Vref on U2 (0.80 V), 12 V off before re-plugging.
5. **STEP pulses not reaching the driver** (shaft held, no steps). Debug mode, release the motors, pulse GPIO4 at 1 Hz: U2 STEP to GND swings 0 / 3.3 V once a second.
6. **The coupler or the nut slips** (motor turned, carriage didn't). Pen line across shaft, coupler and lead screw; step 10 mm; tighten the grub screw on the flat.
7. **Carriage at an end or binding** (clicking buzz). Release, push the carriage over its whole travel by hand.

## Card 5: Rotation motor
*M2 NEMA 17 through the 4:1 gear; U3; STEP GPIO7, DIR GPIO15.*

**Viewpoint:** stand at the drive end, looking toward the phantom. The end-view drawing on the card fixes it: **θ+ (top of shaft toward your right)**, **θ− (top of shaft toward your left)**. To name a part of the machine instead, press **Rename these words** (or Settings) and type new phrases; the buttons change with them.
**Before the first move:** check the cable to the head has slack for a turn either way.
**Do:** choose a step size (**5°**, **15°** or **45°**; 15° is the default) and press **θ+**. Watch the top of the shaft. Then **θ−**.
**Should happen:** the top of the shaft moves to your right by that angle at 15°/s, then back. The card shows the net rotation since power-up and how much is left before the cable wind limit: the board keeps net rotation within ±370° (no slip ring) and refuses a move that would pass it.

| You see | Choose | Means | Fix |
|---|---|---|---|
| Top of the shaft went right on θ+ | **As labelled** | Works | |
| Went left on θ+ | **Went the other way** | Motor direction reversed | `invert.rotDir`: flip the rotation motor direction. Or, with the 12 V supply off, swap one coil pair at the motor connector (A+ with A−) |
| Did not turn | **Didn't move** | Diagnose opens | |

**Diagnose (Didn't move).** Same question as card 4, "What did the motor do when you pressed the button?": **Buzzed or jittered, didn't turn** / **Nothing; the shaft turns freely by hand** / **Nothing; the shaft is held firm** / **The motor turned, the probe shaft didn't**. Causes: **Coil pairs split across the connector**; **Motor unplugged, or a coil open**; **The driver is not energised**; **Current limit too low** (Vref on U3); **STEP pulses not reaching the driver** (pulse GPIO7, meter U3 STEP); **The pinion slips or the gears do not mesh** (pen line across motor shaft and pinion, step 45°); **Shaft binding** (release, turn the probe shaft a full turn by hand).

## Card 6: Press servo
*M3 MG90S; rack and pinion, 10 mm dome tip; signal GPIO16, 5 V from the buck.*

**Do:**
1. Take any load off the tip and keep fingers clear. Press **Attach servo** and confirm ("The servo will jump"): a hobby servo jumps at full speed to its first pulse, 1500 µs.
2. Choose a step size (**1°**, **2°** or **5°**) and press **Tip out toward wall**, then **Tip back in**.
3. Give the verdict (and Apply fix if reversed) **before** marking limits.
4. Find the ends: step out in 2° steps until the rack stops or the servo hums; step back in 2–3°; press **Set out limit here**. Do the same at the in end with **Set in limit here**. Each limit is saved on the board at once. **Clear limits** goes back to the full 600–2400 µs. **Release** stops the pulses (the tip goes limp).

**Should happen:** the tip moves out toward the wall, then back. The card shows the pulse (µs; Moving or Holding, or "Not attached: no pulses"), whether it sits at a limit, and the limits stored on the board ("(set)" or "(not set yet)"). Scans refuse to press until both limits are set.

| You see | Choose | Means | Fix |
|---|---|---|---|
| Tip went out on "Tip out" | **As labelled** | Works | |
| Tip went in on "Tip out" | **Went the other way** | Servo mounted or geared the other way | `invert.servo`: mirror the servo pulses about 1500 µs. Or mount the servo the other way round on the rack |
| Did not move | **Didn't move** | Diagnose opens | |

**Diagnose (Didn't move).** First it asks "What did the servo do?": **Nothing; the horn turns by hand** / **Holds firm, but did not step** / **Buzzes, hums or twitches**. Then:
1. **The servo is not attached.** Press Attach servo first.
2. **No 5 V at the servo.** Red to brown at the plug: about 5.2 V; else check the buck (card 2) and the carriage connector.
3. **Signal not arriving, or no common ground.** Attached, orange to brown reads about 0.25 V DC. 0 V: check the GPIO16 wire and that the buck's ground is joined to the ESP32's. (Debug mode does not pulse this pin.)
4. **Plug turned round.** Brown goes to GND.
5. **Steps too small, or the rack is at its end.** Use 5° and step the other way.
6. **The servo browns out the board.** Power it from the buck, not the ESP32 5 V pin; 470 µF across red and brown.

## Card 7: Advance home switch
*S1 lever switch, NC to GPIO14, C to GND; ESP32 internal pull-up.*

**Do:** no buttons. Press and release the lever by hand, slowly, a few times.
**Should happen:** **State now** reads **Pressed** while you hold it and **Not pressed** when you let go; **Presses seen** goes up once per press; **Pin level (GPIO14)** is Low at rest, High pressed. The page counts the changes and suggests a verdict ("The page saw the state change N times…"); **Count again** restarts the count. A broken wire also reads pressed, on purpose: the carriage then never drives further toward home.

| You see | Choose | Means | Fix |
|---|---|---|---|
| Pressed only while you hold it | **Changes when pressed** | Works | |
| Pressed at rest, not pressed while held | **Reads backwards** | Wired to the NO tab | `invert.advHome`: read the switch as pressed on a low pin instead of high. Or move the wire from the NO tab to the NC tab on the switch |
| Never changes | **Never changes** | Diagnose opens | |

**Diagnose (Never changes):**
1. **Wire broken or connector off: reads pressed all the time.** Unplug S1, meter C to NC: closed at rest, open pressed. Check both wires through the JST.
2. **The carriage is sitting on the switch.** Move 5 mm on card 4 ("Toward phantom"; "away" is refused while pressed), then press again.
3. **Input shorted to ground: reads not pressed all the time.** Unplug S1: the pin should go high (watch GPIO14 in debug mode). Still low: the short is on the board side.
4. **The lever never travels far enough.** Press until it clicks; check the carriage reaches the lever before the hard stop.

## Card 8: Rotation home sensor
*S2 LM393 slot sensor, DO to GPIO18.* Power the module from **3V3**, not 5 V: its DO pull-up goes to VCC and the ESP32-S3 pins are not 5 V tolerant.

**Do:** no buttons. Pass the vane (or a piece of black card) through the slot and out again, a few times.
**Should happen:** **State now** reads **In slot** while it is there and **Clear** when it is out; **Passes seen** counts up; the pin level (GPIO18) changes. The page suggests a verdict from the changes it saw.

| You see | Choose | Means | Fix |
|---|---|---|---|
| In slot only while the vane is there | **Changes when pressed** | Works | |
| In slot when empty, Clear with the vane | **Reads backwards** | The module's output is active the other way | `invert.rotHome`: read the sensor as active on a low pin instead of high. No simple wiring fix on the LM393 module; keep the software flag |
| Never changes | **Never changes** | Diagnose opens | |

**Diagnose (Never changes):**
1. **Sensor not powered.** Power LED lit; VCC to GND on the module: 3.3 V.
2. **DO not connected: reads in slot all the time.** Re-seat the JST; DO switches 0 / 3.3 V as you pass a card; the wire is on DO, not AO.
3. **The vane does not break the beam.** Use black card or a coin. If the module's DO LED toggles but the page doesn't, it is the wire.
4. **Wired to another pin.** The firmware reads GPIO18 only (the old drawing shows IO21). Watch GPIO18 in debug mode.

## Card 9: Load cell
*5 kg bar + U5 HX711; DOUT GPIO12, SCK GPIO13.*

**Do:** with nothing touching the tip, press **Tare**. Then push the tip with a finger.
**Should happen:** "Tared at N counts. Now push the tip." The **Reading since tare** rises while you push (nominal counts, not calibrated). The card also shows the raw count, the noise (peak to peak) and the **Rate**: 80/s is right; **10/s means the HX711 RATE pin is low**. The page suggests a verdict ("The reading rose by up to N counts…"). If the reading is noisy at rest it says "Noisy: …" and asks you to fix that before scanning (re-seat the four load cell wires, join HX711 GND to ESP32 GND).

| You see | Choose | Means | Fix |
|---|---|---|---|
| Reading rises when you push | **Rises when pushed** | Works | |
| Reading falls when you push | **Falls when pushed** | Bridge signal wires the other way | `invert.force`: flip the load cell sign. Or swap A+ and A− at the HX711 |
| No change | **Doesn't change** | Diagnose opens | |

**Diagnose (Doesn't change):**
1. **HX711 not sending samples (DOUT never goes low).** VCC to GND at the HX711: 5 V; DT to GPIO12, SCK to GPIO13. Judge by the Rate (0/s = no samples); GPIO12 reads High even on a working HX711. Debug mode can pulse GPIO13 to trace SCK.
2. **Reading stuck at full scale** (±8388607). Unplug the cell: red–black (E+/E−) and white–green (A−/A+) about 1 kΩ each; check the four screw terminals.
3. **The tip does not load the bar.** Push straight on the bar's free end; if that moves the reading, the mounting is the fault.
4. **Signal wires on channel B.** White and green go on A+ and A−.
5. **A push buried in noise.** Re-seat the four wires, short and twisted; HX711 GND to ESP32 GND.

## Card 10: Depth encoder
*U6 AS5600 on the pinion axle, I²C 0x36; SDA GPIO8, SCL GPIO9.*

**Do:** press **Mark the angle now**. Then press **Tip out 5°** (needs the servo attached on card 6) or turn the pinion by hand toward "out". Then **Tip back in 5°**.
**Should happen:** **AS5600 on I²C: Found**; **Magnet: Detected**, "gain N of 128 (about 64 is right)"; **Change since mark** rises as the tip goes out. The other magnet words are **Too far (weak)**, **Too close (strong)** and **Not detected**; with the chip not answering it shows "Unknown: the AS5600 is not answering". The page suggests a verdict once the angle has moved more than 2°.

| You see | Choose | Means | Fix |
|---|---|---|---|
| Angle rises as the tip goes out | **Rises as tip goes out** | Works | |
| Angle falls as the tip goes out | **Falls** | Encoder counts the other way | `invert.depth`: flip the encoder direction. Or tie the AS5600 DIR pin the other way (GND ↔ 3V3) |
| No change | **Doesn't change** | Diagnose opens | |

**Diagnose (Doesn't change):**
1. **AS5600 not answering at 0x36.** Run the I²C scan; VCC 3.3 V on the module; SDA to GPIO8, SCL to GPIO9. An AS5600L sits at 0x40.
2. **I²C bus stuck.** In debug mode GPIO8 and GPIO9 both read high at rest; unplug the encoder, and if they go high the module was holding them.
3. **Magnet not detected, too far or too close.** Diametrically magnetised, centred 0.5 to 3 mm above the chip. On this board's 3.3 V supply the gain runs 0 to 128: about 64 is a well-placed magnet, 128 means the field is too weak.
4. **The magnet does not turn with the pinion.** Turn the pinion by hand and watch the angle; glue the magnet to the axle end.
5. **The tip did not move.** Do card 6 first.

## Card 11: All together
*Every part above, run from the page one command at a time.*

**Do:** press **Run the sequence** and confirm ("The machine will move"). Watch the machine the whole time. Then, if you want, press **One ring (12 × 30°)**.
**Should happen:** the step list ticks through, each step marked Done:
1. Energise the drivers
2. Advance 2 mm toward the phantom
3. Advance 2 mm back, away from the phantom
4. Rotate 15° θ+
5. Rotate 15° back, θ−
6. Attach the servo
7. Gentle press: tip out 5°
8. Tip back in 5°
9. Release everything

One ring turns the shaft a full turn in 30° steps at 30°/s (θ+, unless that would pass the ±370° wind limit, then θ−), then all the way back so the cable unwinds, then releases the drivers. If neither way fits, it says so: turn back toward 0° on card 5 first.

| You see | Choose | Means |
|---|---|---|
| Every step done, each part moved the way its card says | **Completed** | The V1 gate's "all together" passes |
| A step stopped (Stop all, the home switch, a refusal, the link) | **Stopped with reason** | The step and the reason are saved with the verdict; fix it on that part's card and run again |

The chip shows **Stopped** for the second verdict. Card 11 has no Diagnose panel: each step points at a card that has one.

---

## 3. Debug mode (when a wire has to be traced)

Turn on **Debug** in the top bar. A panel lists the 12 assigned pins (GPIO 4, 5, 6, 7, 15, 16, 18, 8, 9, 12, 13, 14) with their net, where they go, and the live level (High / Low). Only those pins: never the strapping, USB or UART pins.

**Pulse** (1 Hz, stops by itself after 60 s or with Stop pulse, Stop all or `Esc`) is offered on the outputs **4, 5, 6, 7, 15, 13** only, one at a time, and only with the motors released (the panel offers Release if not). Meter the pin at the far end of its wire: it should swing between 0 V and 3.3 V once a second. Pulsing GPIO6 (EN) makes both shafts lock and free once a second. GPIO16 (servo) is never pulsed: a long pulse would drive the servo to an end. The I²C pins and the inputs are read only. GPIO12 (HX711 DOUT) reads High nearly all the time even on a working HX711; judge the HX711 by the Rate on card 9.

## 4. Saving the findings

- Verdicts, notes and readings stay in this browser (they survive a reload). The direction fixes and servo limits live on the board.
- **Findings → Export findings (JSON)** downloads `bench-findings-YYYY-MM-DD-HHMM.json`: time, firmware, the summary, every card's verdict, note, readings and applied fixes, the meter readings, the rotation words and the full device config. Export at the end of the session and whenever you stop for the day.
- **Findings → Import findings…** restores a previous file's verdicts, notes, readings and meter values. It never changes the board's settings.
- **Findings → Clear all verdicts and notes…** starts over (asks first). Settings on the board are not touched.

## 5. Not yet tried on hardware (watch for these the first time)

From `firmware/README.md`:
1. **Both USB sockets.** The firmware talks on both. If one shows nothing, try the other and note which.
2. **EN line at boot.** The drivers should never energise during a reset. Check with the motors unplugged first.
3. **Servo at power-up.** GPIO16 floats for a moment after reset. If the servo twitches, a 10 kΩ pull-down on the signal cures it.
4. **Stepper pulses** (FastAccelStepper) have never turned a motor.
5. **After pulsing a STEP pin** in debug mode, if that motor will not move, reset the board and note it.
6. **HX711 at 80/s** needs the RATE pin high (card 9 shows the rate).
7. **I²C on a long cable** runs at 100 kHz on the chip's internal pull-ups plus the module's.
8. **RGB LED pin.** Both GPIO48 and GPIO38 are driven for Identify.

Commands in this guide were run on 2026-11-25 on a development machine. The upload and the serial monitor could only be tried without a board.

---

*Student prototype, not a medical device.*
