// The Diagnose panels: what to check when a part gives "No response", most likely first.
//
// Each card has an ordered list of causes. Electrical facts are for the parts on the wiring page
// (docs/bench/wiring-pinmap.md): A4988 carriers, NEMA 17 motors, MG90S servo, HX711 + 5 kg bar, AS5600,
// S1 lever switch (NC to GPIO14, C to GND, ESP32 internal pull-up; rev C has no R5/C5) and S2 LM393 slot module (DO to GPIO18).
//
// The order adapts to what the page can see: a cause the live readings point at ("seen") moves up, one they
// rule out moves to the bottom and says why. For the motors the page cannot feel the shaft, so the person
// says what they noticed ("it buzzed", "the shaft was free") and the causes that fit move up.
import type { HelloEvent, IoEvent, LinkState } from "../board";
import { FW_VERSION } from "../board";
import type { CardFinding } from "../state/findings";
import { METER_LINES, lineState, type CardId } from "./defs";

export interface DiagCtx {
  link: LinkState;
  hello: HelloEvent | null;
  io: IoEvent | null;
  /** Outage codes the firmware reported per part (`hx711_not_ready`, `as5600_missing`, `i2c_bus`). */
  partCodes: Partial<Record<string, string>>;
  cards: Record<CardId, CardFinding>;
  meter: Record<string, string>;
  /** What the person noticed (one of the card's observation values), if they said. */
  obs: string | null;
}

/** Something on the page that helps with the check. */
export type DiagHelp =
  | { kind: "debug"; gpio: number; label?: string }
  | { kind: "i2c" }
  | { kind: "flash" }
  | { kind: "reconnect" }
  | { kind: "card"; id: CardId; label: string };

export interface Cause {
  id: string;
  /** The likely cause, short. */
  title: string;
  /** Why it gives this symptom (the electrics in one or two sentences). */
  why: string;
  /** What to do to confirm or fix it. */
  check: string;
  help?: DiagHelp;
  /** Observations that make this cause likely. */
  obs?: string[];
  /** The live readings point at this cause: say what the page sees. */
  seen?: (c: DiagCtx) => string | null;
  /** The live readings speak against this cause: say why. */
  ruledOut?: (c: DiagCtx) => string | null;
}

export interface Observation {
  value: string;
  label: string;
}

export interface DiagDef {
  /** What to notice before reading the list (motors), if the page cannot see it. */
  ask?: { question: string; options: Observation[] };
  /** A warning that matters whatever the cause. */
  note?: string;
  causes: Cause[];
}

export interface RankedCause extends Cause {
  seenText: string | null;
  ruledOutText: string | null;
  fits: boolean;
}

/** Order the causes for what the page sees now: seen + fits the observation first, ruled out last, else as listed. */
export function rankCauses(def: DiagDef, ctx: DiagCtx): RankedCause[] {
  const ranked = def.causes.map((c, i) => {
    const ruledOutText = c.ruledOut?.(ctx) ?? null;
    const seenText = ruledOutText ? null : c.seen?.(ctx) ?? null;
    const fits = !!ctx.obs && !!c.obs?.includes(ctx.obs);
    const score = (ruledOutText ? -10 : 0) + (seenText ? 2 : 0) + (fits ? 1 : 0);
    return { c: { ...c, seenText, ruledOutText, fits }, score, i };
  });
  ranked.sort((a, b) => b.score - a.score || a.i - b.i);
  return ranked.map((r) => r.c);
}

// ------------------------------------------------------------ helpers
const meterOut = (ctx: DiagCtx, ids: string[]) => {
  const bad = METER_LINES.filter((l) => ids.includes(l.id) && lineState(l, ctx.meter[l.id]) === "out");
  return bad.length ? `Card 2 has ${bad.map((l) => `“${l.label}” at ${ctx.meter[l.id]}`).join(" and ")}, out of range.` : null;
};
const meterIn = (ctx: DiagCtx, ids: string[]) =>
  ids.every((id) => lineState(METER_LINES.find((l) => l.id === id)!, ctx.meter[id]) === "in") ? `Card 2 has ${ids.length === 1 ? "this reading" : "these readings"} in range.` : null;
const enableOk = (ctx: DiagCtx) => (ctx.cards.enable.verdict === "ok" ? "Card 3 says the shafts lock when energised." : null);

// ------------------------------------------------------------ steppers (cards 4 and 5)
/**
 * Shown on cards 3, 4 and 5. Plugging or unplugging a stepper while an A4988 has VMOT on is the usual way to
 * destroy the driver (the coil current has nowhere to go and the voltage spike kills the output stage).
 */
const DRIVER_POWER_NOTE =
  "Switch the 12 V supply off before you plug or unplug a motor, fit a jumper or re-seat a connector on U2 or U3. Pressing Release is not enough: an A4988 can be destroyed when a motor is connected or disconnected while 12 V is on. Metering with 12 V on is fine.";
const MOTOR_ASK = (thing: string) => ({
  question: "What did the motor do when you pressed the button?",
  options: [
    { value: "buzz", label: "Buzzed or jittered, didn't turn" },
    { value: "free", label: "Nothing; the shaft turns freely by hand" },
    { value: "held", label: "Nothing; the shaft is held firm" },
    { value: "spun", label: `The motor turned, the ${thing} didn't` },
  ],
});

function stepperCauses(axis: "adv" | "rot"): Cause[] {
  const adv = axis === "adv";
  const drv = adv ? "U2" : "U3";
  const step = adv ? 4 : 7;
  const coils = adv ? ["advA", "advB"] : ["rotA", "rotB"];
  const vref = adv ? "vrefAdv" : "vrefRot";
  return [
    {
      id: "splitCoil",
      title: "Coil pairs split across the connector",
      why: "A stepper has two coils. If the plug pairs one wire of each coil, the driver energises the wrong windings and the motor buzzes or jitters in place instead of turning.",
      check:
        "Switch the 12 V supply off first. Then unplug the motor and find the pairs with the meter: two wires that read 1 to 5 Ω are one coil. Put one pair on 1A/1B and the other on 2A/2B. On a 4-pin plug the usual cure is swapping the two middle wires. There is no software fix for this one.",
      obs: ["buzz"],
    },
    {
      id: "unplugged",
      title: "Motor unplugged, or a coil open",
      why: "A shaft only holds and turns when both coils carry current. With a plug off or one coil open the driver runs but the shaft stays free.",
      check: `Switch the 12 V supply off first. Then unplug the motor and meter both coil pairs at its plug: 1 to 5 Ω each (card 2). Re-seat the connector at the ${drv} board and at the motor before 12 V goes back on.`,
      obs: ["free"],
      seen: (c) => meterOut(c, coils),
      help: { kind: "card", id: "meter", label: "Go to card 2" },
    },
    {
      id: "notEnergised",
      title: "The driver is not energised",
      why: "With EN high, no 12 V, or RST not tied to SLP, the driver ignores the steps and the shaft turns freely.",
      check: "Do card 3 first: press Energise and feel this shaft. If it does not lock, follow card 3's own Diagnose list.",
      obs: ["free"],
      ruledOut: enableOk,
      help: { kind: "card", id: "enable", label: "Go to card 3" },
    },
    {
      id: "vref",
      title: "Current limit too low",
      why: `Vref on ${drv} sets the coil current (0.80 V is about 1.0 A on R100 boards). Far below that the motor holds weakly and stalls on the ${adv ? "lead screw" : "gear"} load, often with a faint hum.`,
      check: `Switch 12 V off and unplug the motors, then switch 12 V back on. Meter Vref on the ${drv} trimmer to GND: 0.80 V (card 2), and turn it up slowly if it is low. Switch 12 V off again before you plug the motors back in.`,
      obs: ["free", "buzz"],
      seen: (c) => meterOut(c, [vref]),
      ruledOut: (c) => meterIn(c, [vref]),
    },
    {
      id: "stepSignal",
      title: "STEP pulses not reaching the driver",
      why: `The shaft is held, so ${drv} is energised, but it never steps: the pulses from GPIO${step} are not arriving at its STEP pin.`,
      check: `Open debug mode, release the motors, and pulse GPIO${step} at 1 Hz. A meter from ${drv} STEP to GND should swing between 0 and 3.3 V once a second. If it swings at the ESP32 pin but not at the driver, the wire or its connector is open.`,
      obs: ["held"],
      help: { kind: "debug", gpio: step, label: `Pulse GPIO${step} in debug mode` },
    },
    adv
      ? {
          id: "coupling",
          title: "The coupler or the nut slips",
          why: "The motor turns but the carriage stays: the coupler grub screw is not on the motor shaft's flat, or the T8 nut is not fixed to the carriage.",
          check: "Draw a pen line across the motor shaft, coupler and lead screw, step 10 mm, and see which part slipped. Tighten the grub screws on the flat.",
          obs: ["spun"],
        }
      : {
          id: "coupling",
          title: "The pinion slips or the gears do not mesh",
          why: "The motor turns but the probe shaft stays: the pinion grub screw is loose on the motor shaft, or the 4:1 gears are not in mesh.",
          check: "Draw a pen line across the motor shaft and pinion, step 45°, and see which part slipped. Tighten the grub screw and check the gear mesh.",
          obs: ["spun"],
        },
    adv
      ? {
          id: "jammed",
          title: "Carriage at an end or binding",
          why: "At a hard stop or on a binding rail the motor stalls and skips with a clicking buzz.",
          check: "Release the motors and push the carriage by hand over its whole travel: it should run smoothly. Check the rail block and that the lead screw is straight.",
          obs: ["buzz", "held"],
          seen: (c) => (c.io?.advHome.on ? "The home switch reads pressed: the carriage may be sitting at its home end." : null),
        }
      : {
          id: "jammed",
          title: "Shaft binding",
          why: "A tight bearing, the probe rubbing the bore, or the cable pulled tight makes the motor stall and skip.",
          check: "Release the motors and turn the probe shaft by hand through a full turn: it should turn evenly.",
          obs: ["buzz", "held"],
        },
  ];
}

// ------------------------------------------------------------ the table
export const DIAGNOSE: Partial<Record<CardId, DiagDef>> = {
  board: {
    causes: [
      {
        id: "link",
        title: "No link to the board",
        why: "Identify goes over the USB link. Without it the board never hears the command.",
        check: "Use a USB-C data cable (some cables only charge). Try the other USB-C socket. Close any other program holding the port (Arduino serial monitor, pio device monitor), then press Connect.",
        help: { kind: "reconnect" },
        seen: (c) => (c.link !== "open" ? "The page is not connected to a board." : null),
        ruledOut: (c) => (c.link === "open" ? "The board answers over the link." : null),
      },
      {
        id: "firmware",
        title: "Other firmware on the board, or none",
        why: "A board fresh from the box, or flashed with another sketch, does not speak this page's protocol.",
        check: "Flash the firmware from this page (Flash firmware in the top bar), then connect again.",
        help: { kind: "flash" },
        seen: (c) => (c.hello && c.hello.fw !== FW_VERSION ? `The board reports firmware ${c.hello.fw}; this page expects ${FW_VERSION}.` : null),
        ruledOut: (c) => (c.hello && c.hello.fw === FW_VERSION ? `The board runs firmware ${c.hello.fw}, the one this page expects.` : null),
      },
      {
        id: "led",
        title: "No RGB LED where the firmware drives it",
        why: "The firmware drives the addressable RGB LED on both GPIO48 (DevKitC-1 v1.0) and GPIO38 (v1.1). Some clone boards have no RGB LED, or a plain one on another pin.",
        check: "Look for the small LED next to the “RGB” label near the USB sockets. If there is none, the link itself shows the board runs: say so in the note and judge this card by the firmware version.",
        seen: (c) => (c.link === "open" && c.hello?.fw === FW_VERSION ? "The board answers with the right firmware, so only the LED itself is left." : null),
      },
      {
        id: "brownout",
        title: "The board resets on weak power",
        why: "A brownout reset means the 3.3 V supply sagged. The board restarts and the blink is cut short.",
        check: "Plug USB straight into the Mac, not a hub. Rev C has no D1: the DevKit's own diode keeps USB and the buck apart. With 12 V off, pull the J5 5V jumper so USB is not also feeding the servo and HX711.",
        seen: (c) => (c.hello?.reset === "brownout" ? "The last reset was a brownout." : null),
      },
    ],
  },

  enable: {
    note: DRIVER_POWER_NOTE,
    ask: {
      question: "What did you feel after Energise?",
      options: [
        { value: "neither", label: "Neither shaft locks" },
        { value: "one", label: "One locks, the other doesn't" },
      ],
    },
    causes: [
      {
        id: "vmot",
        title: "No 12 V at the drivers",
        why: "The A4988 drives the coils from VMOT (8 to 35 V). With only logic power it accepts commands but no coil current flows.",
        check: "Energise, then meter VMOT to GND on U2 and U3: about 12 V. Check the 12 V switch, the jack, and the 100 µF capacitor at each driver.",
        obs: ["neither"],
      },
      {
        id: "en",
        title: "The EN line does not reach the drivers",
        why: "One jumper from GPIO6 enables both A4988s (the two ENs are tied on the back of the driver board); EN is active-low. Rev C has no pull-up: each carrier's own 100 kΩ pull-down holds EN low, so an open wire leaves the drivers energised. If they never lock, something holds EN high: the jumper is in the wrong socket of the jumper row (the MS sockets sit on 3V3) or GPIO6 is not reaching it.",
        check:
          "Check the jumper is in the EN socket (left end of each jumper row). Press Energise and meter EN to GND at each driver: 0 V when energised, about 3.3 V when released. Debug mode shows GPIO6 and can pulse it at 1 Hz: the shafts should lock and free once a second.",
        obs: ["neither"],
        help: { kind: "debug", gpio: 6, label: "Watch GPIO6 in debug mode" },
      },
      {
        id: "rstSlp",
        title: "RST not tied to SLP",
        why: "The A4988 carrier pulls SLP up but leaves RST floating. Without the RST–SLP jumper the driver can sit in reset with its outputs off.",
        check: "Meter RST to GND on each driver: it should read the logic supply (3.3 V), the same as SLP. Switch 12 V off, then fit the jumper or a wire between the two pins.",
        obs: ["neither", "one"],
      },
      {
        id: "vdd",
        title: "No logic power on a driver",
        why: "VDD (3 to 5.5 V) powers the A4988's logic. Without it the driver ignores EN, STEP and DIR.",
        check: "Meter VDD to GND on each driver: 3.3 V, and check the GND pin next to it goes to the ESP32's ground.",
        obs: ["neither", "one"],
      },
      {
        id: "vref",
        title: "Current limit set near zero",
        why: "Vref sets the coil current. At almost 0 V the driver is on but pushes almost no current, so the shaft barely resists.",
        check: "Meter Vref on each trimmer: 0.80 V (card 2).",
        obs: ["one", "neither"],
        seen: (c) => meterOut(c, ["vrefAdv", "vrefRot"]),
        ruledOut: (c) => meterIn(c, ["vrefAdv", "vrefRot"]),
        help: { kind: "card", id: "meter", label: "Go to card 2" },
      },
      {
        id: "motor",
        title: "That motor is unplugged, or a coil is open",
        why: "A shaft only holds when both coils carry current.",
        check: "Switch 12 V off first. Then unplug that motor, meter each coil pair at the plug: 1 to 5 Ω (card 2), and re-seat the connector before 12 V goes back on.",
        obs: ["one"],
        seen: (c) => meterOut(c, ["advA", "advB", "rotA", "rotB"]),
        help: { kind: "card", id: "meter", label: "Go to card 2" },
      },
    ],
  },

  adv: { note: DRIVER_POWER_NOTE, ask: MOTOR_ASK("carriage"), causes: stepperCauses("adv") },
  rot: { note: DRIVER_POWER_NOTE, ask: MOTOR_ASK("probe shaft"), causes: stepperCauses("rot") },

  servo: {
    ask: {
      question: "What did the servo do?",
      options: [
        { value: "silent", label: "Nothing; the horn turns by hand" },
        { value: "held", label: "Holds firm, but did not step" },
        { value: "buzz", label: "Buzzes, hums or twitches" },
      ],
    },
    causes: [
      {
        id: "notAttached",
        title: "The servo is not attached",
        why: "A released servo gets no pulses and never moves.",
        check: "Press Attach servo on this card first, then step.",
        seen: (c) => (c.io && !c.io.servo.on ? "The board is sending no pulses: the servo is not attached." : null),
        ruledOut: (c) => (c.io?.servo.on ? "The board is sending pulses." : null),
      },
      {
        id: "power",
        title: "No 5 V at the servo",
        why: "The MG90S runs on 4.8 to 6 V from the buck. Without it the horn is limp and silent whatever the signal does.",
        check: "With 12 V on, meter red to brown at the servo plug: about 5.2 V. If it is missing, check the buck output (card 2) and the connector on the carriage.",
        obs: ["silent"],
      },
      {
        id: "signal",
        title: "Signal not arriving, or no common ground",
        why: "The pulse on GPIO16 is measured against the ESP32's ground. If the orange wire is open, or the buck's ground is not joined to the ESP32's, the servo sees no valid pulses and goes limp.",
        check:
          "With the servo attached, meter orange to brown at the plug: about 0.25 V DC (a 1.5 ms pulse every 20 ms). 0 V means no signal: check the wire to GPIO16 and the ground link. Debug mode cannot pulse this pin; a long pulse would drive the servo to an end.",
        obs: ["silent"],
      },
      {
        id: "plug",
        title: "Plug turned round",
        why: "Servo plugs run brown, red, orange (GND, +5 V, signal). Turned round, the signal lands on the servo's ground and nothing happens. An MG90S usually survives it.",
        check: "Check that brown goes to GND at the header.",
        obs: ["silent"],
      },
      {
        id: "small",
        title: "Steps too small, or the rack is at its end",
        why: "1° is taken as 10 µs. An MG90S ignores changes under about 5 µs, and it cannot push past the end of the rack (it hums and gets warm there).",
        check: "Use the 5° step and step the other way. If it hums at rest, step back in a few degrees and mark that limit.",
        obs: ["held", "buzz"],
        seen: (c) => (c.io?.servo.at ? `The board says the tip sits on its ${c.io.servo.at} limit.` : null),
      },
      {
        id: "brownout",
        title: "The servo browns out the board",
        why: "A servo pulls a burst of current as it starts. On a weak 5 V rail the ESP32 resets and the servo stops getting pulses.",
        check: "Power the servo from the buck, not from the ESP32's 5 V pin, and put 470 µF across red and brown at the plug.",
        obs: ["buzz"],
        seen: (c) => (c.hello?.reset === "brownout" ? "The board's last reset was a brownout." : null),
      },
    ],
  },

  advHome: {
    note: "S1 is wired NC to GPIO14 and C to GND, with the ESP32's internal pull-up (about 45 kΩ; rev C has no external resistor or filter cap, the firmware debounces): at rest the closed contact holds the pin low; pressed, or with a broken wire, the pull-up makes it high. A broken wire reading as pressed is on purpose: the carriage then never drives further toward home.",
    causes: [
      {
        id: "broken",
        title: "Wire broken or connector off: reads pressed all the time",
        why: "With the NC wire or the C-to-GND wire open, nothing pulls GPIO14 low, so it stays high.",
        check: "Unplug S1 and meter continuity C to NC on the switch: closed at rest, open when pressed. Then check both wires through the JST.",
        seen: (c) => (c.io && c.io.advHome.raw === 1 ? "GPIO14 reads high right now." : null),
        ruledOut: (c) => (c.io && c.io.advHome.raw === 0 ? "GPIO14 reads low now, so the circuit is closed." : null),
      },
      {
        id: "carriageOn",
        title: "The carriage is sitting on the switch",
        why: "At the home end the carriage holds the lever down, so the state never changes when you press it.",
        check: "Move the carriage 5 mm away from home on card 4 (“Away from phantom” is refused while pressed; use “Toward phantom”), then press the lever again.",
        seen: (c) => (c.io && c.io.advHome.raw === 1 ? "GPIO14 reads high (pressed) right now." : null),
        ruledOut: (c) => (c.io && c.io.advHome.raw === 0 ? "The switch reads not pressed." : null),
      },
      {
        id: "shortLow",
        title: "Input shorted to ground: reads not pressed all the time",
        why: "If the GPIO14 wire touches ground (pinched, or both wires on the C tab), the pin stays low even when the contact opens.",
        check: "Unplug S1: the pin should go high through the pull-up (watch it in debug mode). If it stays low with S1 unplugged, the short is on the board side.",
        seen: (c) => (c.io && c.io.advHome.raw === 0 ? "GPIO14 reads low right now." : null),
        ruledOut: (c) => (c.io && c.io.advHome.raw === 1 ? "GPIO14 reads high now, so it is not shorted to ground." : null),
        help: { kind: "debug", gpio: 14, label: "Watch GPIO14 in debug mode" },
      },
      {
        id: "lever",
        title: "The lever never travels far enough",
        why: "The microswitch only changes over at the end of the lever's travel, with a click.",
        check: "Press the lever tip until it clicks. If the carriage is meant to press it, check that it reaches the lever before the hard stop.",
      },
    ],
  },

  rotHome: {
    note: "Power the slot module from 3V3, not 5 V: its DO pull-up goes to VCC, and the ESP32-S3 pins are not 5 V tolerant.",
    causes: [
      {
        id: "unpowered",
        title: "Sensor not powered",
        why: "Without VCC the module's output transistor is off and its own pull-up has nothing to pull to, so GPIO18 sits low.",
        check: "The module's power LED should be lit. Meter VCC to GND on the module: 3.3 V.",
        seen: (c) => (c.io && c.io.rotHome.raw === 0 ? "GPIO18 reads low right now." : null),
        ruledOut: (c) => (c.io && c.io.rotHome.raw === 1 ? "GPIO18 reads high, so the line is not dead low." : null),
      },
      {
        id: "doOpen",
        title: "DO not connected: reads in slot all the time",
        why: "With the DO wire open, the ESP32's weak internal pull-up holds GPIO18 high, which reads as “in slot”.",
        check: "Re-seat the JST. Meter DO at the module while you pass a card: it should switch between about 0 V and 3.3 V. Make sure the wire is on DO, not AO.",
        seen: (c) => (c.io && c.io.rotHome.raw === 1 ? "GPIO18 reads high right now." : null),
        ruledOut: (c) => (c.io && c.io.rotHome.raw === 0 ? "GPIO18 reads low now, so the wire is not open." : null),
      },
      {
        id: "beam",
        title: "The vane does not break the beam",
        why: "The slot sensor looks through an infrared beam. Thin paper or clear plastic lets infrared through; the vane must be opaque and pass right through the slot.",
        check: "Use black card or a coin. Most modules have a DO LED that toggles when the beam is broken: if that LED toggles but the page does not, the fault is the wire; if it does not toggle, it is the sensor or its power.",
      },
      {
        id: "pin",
        title: "Wired to another pin",
        why: "The firmware reads GPIO18 only. (The schematic drawing still shows IO21; change C2 moved it to GPIO18.)",
        check: "Watch GPIO18 in debug mode while you pass a card.",
        help: { kind: "debug", gpio: 18, label: "Watch GPIO18 in debug mode" },
      },
    ],
  },

  force: {
    causes: [
      {
        id: "notReady",
        title: "HX711 not sending samples (DOUT never goes low)",
        why: "The HX711 pulls DOUT low when a sample is ready. If it never does, it has no power, DT and SCK are swapped, or they go to other pins.",
        check:
          "Meter VCC to GND at the HX711: 5 V (and VDD 3.3 V if your module has that pin). Check DT to GPIO12 and SCK to GPIO13. Debug mode shows GPIO12 High even on a working HX711 (the board takes each sample within a millisecond), so judge by the Rate on this card: 0/s means no samples. Pulsing GPIO13 there lets you meter SCK at the HX711.",
        seen: (c) => (c.partCodes.force === "hx711_not_ready" || (c.io && !c.io.force.ok) ? "The board gets no samples from the HX711." : null),
        ruledOut: (c) => (c.io?.force.ok && !c.partCodes.force ? (c.io.force.sps > 0 ? `Samples arrive at ${c.io.force.sps}/s.` : "Samples arrive.") : null),
        help: { kind: "debug", gpio: 13, label: "Trace SCK: GPIO13 in debug mode" },
      },
      {
        id: "railed",
        title: "Reading stuck at full scale",
        why: "An open input lets the amplifier (gain 128) drift to one end: A+ or A− off, or E+/E− off so the bridge has no excitation.",
        check: "Unplug the load cell and meter it: red to black (E+/E−) and white to green (A−/A+) about 1 kΩ each. Then check all four screw terminals on the HX711.",
        seen: (c) => (c.io?.force.rail ? "The reading sits at full scale (±8388607 counts)." : null),
        ruledOut: (c) => (c.io?.force.ok && !c.io.force.rail ? "The reading is not at full scale." : null),
      },
      {
        id: "unloaded",
        title: "The tip does not load the bar",
        why: "The bar only measures the bend between its two mounting ends. If both ends sit on the same part, or the tip's force goes around the bar, the bridge sees nothing.",
        check: "Push straight on the free end of the bar with a finger. If the reading moves now, the fault is the mounting. The arrow on the bar shows the loading direction.",
        seen: (c) =>
          c.io?.force.ok && !c.io.force.rail && c.io.force.noise < 2000 ? `Samples arrive and look normal (noise ${c.io.force.noise} counts), so the electronics are alive.` : null,
      },
      {
        id: "channelB",
        title: "Signal wires on channel B",
        why: "The firmware reads channel A at gain 128. Wires on B+ and B− are never read.",
        check: "The two signal wires (white and green) go on A+ and A−.",
      },
      {
        id: "noisy",
        title: "A push buried in noise",
        why: "A loose E− or A− wire, or no common ground, makes the reading jump by thousands of counts and hides a push.",
        check: "Re-seat the four load cell wires, keep them short and twisted, and join the HX711 GND to the ESP32 GND.",
        seen: (c) => (c.io?.force.ok && c.io.force.noise >= 2000 ? `The noise is ${c.io.force.noise} counts peak to peak.` : null),
      },
    ],
  },

  depth: {
    causes: [
      {
        id: "missing",
        title: "AS5600 not answering at 0x36",
        why: "The encoder must answer at I²C address 0x36. No answer means no 3.3 V at its VCC, SDA and SCL swapped, a loose JST, or an AS5600L (that variant sits at 0x40).",
        check: "Run the I²C scan. Meter VCC to GND on the module: 3.3 V. SDA goes to GPIO8, SCL to GPIO9.",
        seen: (c) => (c.io && !c.io.depth.ok && c.partCodes.depth !== "i2c_bus" ? "The board gets no answer from the AS5600." : null),
        ruledOut: (c) => (c.io?.depth.ok ? "The AS5600 answers on the bus." : null),
        help: { kind: "i2c" },
      },
      {
        id: "busStuck",
        title: "I²C bus stuck",
        why: "SDA and SCL idle high through pull-ups. A short to ground, or a module without power holding a line down, keeps one low and nothing on the bus can talk.",
        check: "In debug mode GPIO8 and GPIO9 should both read high at rest. Unplug the encoder: if they go high, the module is holding them.",
        seen: (c) => (c.partCodes.depth === "i2c_bus" ? "The board reports an I²C bus error (SDA or SCL held low)." : null),
        ruledOut: (c) => (c.io?.depth.ok ? "The bus works: the AS5600 answers." : null),
        help: { kind: "debug", gpio: 8, label: "Watch GPIO8 and 9 in debug mode" },
      },
      {
        id: "magnet",
        title: "Magnet not detected, too far or too close",
        why: "The AS5600 needs a diametrically magnetised magnet (poles across the face, not top and bottom), centred 0.5 to 3 mm above the chip. Its gain (AGC) rises as the field weakens: on this board's 3.3 V supply it runs 0 to 128, about 64 for a well-placed magnet, 128 when the field is too weak.",
        check: "Check the magnet type and the gap, and centre it on the chip.",
        seen: (c) =>
          c.io?.depth.ok && c.io.depth.mag !== "ok"
            ? `Magnet status: ${c.io.depth.mag === "none" ? "not detected" : c.io.depth.mag === "weak" ? "too weak (too far)" : "too strong (too close)"}, gain ${c.io.depth.agc} of 128.`
            : null,
        ruledOut: (c) => (c.io?.depth.ok && c.io.depth.mag === "ok" ? `The magnet is detected (gain ${c.io.depth.agc} of 128).` : null),
      },
      {
        id: "slips",
        title: "The magnet does not turn with the pinion",
        why: "If the magnet is loose in its holder, or sits on a part that does not turn, the angle stays still while the tip moves.",
        check: "Turn the pinion by hand and watch the angle. Glue the magnet to the axle end.",
        seen: (c) => (c.io?.depth.ok && c.io.depth.mag === "ok" ? "The chip and the magnet look fine, so suspect the mechanics." : null),
      },
      {
        id: "tipStill",
        title: "The tip did not move",
        why: "The encoder only changes when the pinion turns.",
        check: "Do card 6 first: attach the servo and step the tip out.",
        ruledOut: (c) => (c.cards.servo.verdict === "ok" ? "Card 6 says the servo steps as labelled." : null),
        help: { kind: "card", id: "servo", label: "Go to card 6" },
      },
    ],
  },
};
