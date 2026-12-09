// The 11 cards, in bring-up order (docs/bench/wiring-pinmap.md). One table so the page, the export and the
// bring-up guide (docs/bench/BRINGUP.md) all use the same names and verdict words.
import type { InvertKey } from "../board";

export const CARD_IDS = ["board", "meter", "enable", "adv", "rot", "servo", "advHome", "rotHome", "force", "depth", "all"] as const;
export type CardId = (typeof CARD_IDS)[number];

/** A verdict the user gives. `stopped` is only for card 11. Card 2 has no verdict of its own (it is per line). */
export type Verdict = "ok" | "reversed" | "dead" | "stopped";

export interface CardDef {
  id: CardId;
  n: number;
  title: string;
  /** Part reference and pins, small text under the title. */
  parts: string;
  /** What to do, one or two plain sentences. */
  how: string;
  /** The words on the verdict buttons. Omitted = that verdict does not exist for this card. */
  verdicts: Partial<Record<Verdict, string>>;
  /** The software fix for "reversed". */
  fix?: { key: InvertKey; what: string; wiring: string };
}

export const CARDS: CardDef[] = [
  {
    id: "board",
    n: 1,
    title: "Board and link",
    parts: "ESP32-S3-DevKitC-1; RGB LED on GPIO48 or GPIO38; I²C on GPIO8 / 9",
    how: "Press Identify and watch the board: the RGB LED should blink white five times. The I²C scan should find the encoder at 0x36.",
    verdicts: { ok: "Blinks", dead: "Nothing" },
  },
  {
    id: "meter",
    n: 2,
    title: "Meter checks",
    parts: "Multimeter, nothing powered except where a line says so",
    how: "Type each reading as the meter shows it. The page says whether it is in range.",
    verdicts: {},
  },
  {
    id: "enable",
    n: 3,
    title: "Driver enable",
    parts: "U2 and U3 A4988; DRV_EN on GPIO6 (both drivers); 12 V on",
    how: "Press Energise, then try to turn each motor shaft by hand. Press Release and try again.",
    verdicts: { ok: "Shafts lock", reversed: "Locks when released", dead: "Never locks" },
    fix: { key: "enable", what: "Energise the drivers on EN high instead of low", wiring: "No wiring fix: the A4988 EN input is active-low; check the EN jumper sits in an EN socket of the jumper row." },
  },
  {
    id: "adv",
    n: 4,
    title: "Advance motor",
    parts: "M1 NEMA 17 + T8 lead screw; U2; STEP GPIO4, DIR GPIO5",
    how: "Choose a step size and press Toward phantom. The carriage should move toward the phantom by that much.",
    verdicts: { ok: "As labelled", reversed: "Went the other way", dead: "Didn't move" },
    fix: { key: "advDir", what: "Flip the advance motor direction", wiring: "Or, with the 12 V supply off, swap one coil pair at the motor connector (A+ with A−)." },
  },
  {
    id: "rot",
    n: 5,
    title: "Rotation motor",
    parts: "M2 NEMA 17 through the 4:1 gear; U3; STEP GPIO7, DIR GPIO15",
    how: "Stand at the drive end, looking toward the phantom. Press θ+ and watch the top of the shaft.",
    verdicts: { ok: "As labelled", reversed: "Went the other way", dead: "Didn't move" },
    fix: { key: "rotDir", what: "Flip the rotation motor direction", wiring: "Or, with the 12 V supply off, swap one coil pair at the motor connector (A+ with A−)." },
  },
  {
    id: "servo",
    n: 6,
    title: "Press servo",
    parts: "M3 MG90S; rack and pinion, 10 mm dome tip; signal GPIO16, 5 V from the buck",
    how: "Attach the servo, then step the tip out and back in. Mark the out and in limits a little inside where the rack stops.",
    verdicts: { ok: "As labelled", reversed: "Went the other way", dead: "Didn't move" },
    fix: { key: "servo", what: "Mirror the servo pulses about 1500 µs", wiring: "Or mount the servo the other way round on the rack." },
  },
  {
    id: "advHome",
    n: 7,
    title: "Advance home switch",
    parts: "S1 lever switch, NC to GPIO14, C to GND; ESP32 internal pull-up",
    how: "Press the lever by hand a few times. The state should read pressed while you hold it, and the count should go up once per press.",
    verdicts: { ok: "Changes when pressed", reversed: "Reads backwards", dead: "Never changes" },
    fix: { key: "advHome", what: "Read the switch as pressed on a low pin instead of high", wiring: "Or move the wire from the NO tab to the NC tab on the switch." },
  },
  {
    id: "rotHome",
    n: 8,
    title: "Rotation home sensor",
    parts: "S2 LM393 slot sensor, DO to GPIO18",
    how: "Pass the vane (or a card) through the slot. The state should read “in slot” while it is there.",
    verdicts: { ok: "Changes when pressed", reversed: "Reads backwards", dead: "Never changes" },
    fix: { key: "rotHome", what: "Read the sensor as active on a low pin instead of high", wiring: "No simple wiring fix on the LM393 module; keep the software flag." },
  },
  {
    id: "force",
    n: 9,
    title: "Load cell",
    parts: "5 kg bar + U5 HX711; DOUT GPIO12, SCK GPIO13",
    how: "Press Tare with nothing touching the tip, then push the tip with a finger. The reading should rise while you push.",
    verdicts: { ok: "Rises when pushed", reversed: "Falls when pushed", dead: "Doesn't change" },
    fix: { key: "force", what: "Flip the load cell sign", wiring: "Or swap A+ and A− at the HX711." },
  },
  {
    id: "depth",
    n: 10,
    title: "Depth encoder",
    parts: "U6 AS5600 on the pinion axle, I²C 0x36; SDA GPIO8, SCL GPIO9",
    how: "Move the tip out with the servo card (or turn the pinion by hand). The angle should rise as the tip goes out.",
    verdicts: { ok: "Rises as tip goes out", reversed: "Falls", dead: "Doesn't change" },
    fix: { key: "depth", what: "Flip the encoder direction", wiring: "Or tie the AS5600 DIR pin the other way (GND ↔ 3V3)." },
  },
  {
    id: "all",
    n: 11,
    title: "All together",
    parts: "Every part above, run from the page one command at a time",
    how: "Runs: energise → 2 mm toward phantom and back → 15° θ+ and back → one gentle press → release. Watch the machine the whole time; Stop all (Esc) ends it.",
    verdicts: { ok: "Completed", stopped: "Stopped with reason" },
  },
];

export const cardDef = (id: CardId) => CARDS.find((c) => c.id === id)!;

// --------------------------------------------------------------- card 2 lines
export interface MeterLine {
  id: string;
  label: string;
  /** What to measure and with what power state. */
  hint: string;
  unit: "Ω" | "V";
  min: number;
  max: number;
  /** Text for the expected range. */
  expect: string;
}

/**
 * Tolerances are assumptions (logged in the ledger): a rail is "not shorted" above 100 Ω; coils 1–5 Ω (spec);
 * buck 5.20 V ± 0.10 V; Vref 0.80 V ± 0.05 V.
 */
export const METER_LINES: MeterLine[] = [
  { id: "r12", label: "12 V rail to GND", hint: "Power off. Meter on Ω.", unit: "Ω", min: 100, max: Infinity, expect: "over 100 Ω (no short)" },
  { id: "r5", label: "5 V rail to GND", hint: "Power off. Meter on Ω.", unit: "Ω", min: 100, max: Infinity, expect: "over 100 Ω (no short)" },
  { id: "r33", label: "3V3 rail to GND", hint: "Power off. Meter on Ω.", unit: "Ω", min: 100, max: Infinity, expect: "over 100 Ω (no short)" },
  { id: "advA", label: "Advance motor, coil pair A", hint: "12 V off, motor unplugged, per pair.", unit: "Ω", min: 1, max: 5, expect: "1 to 5 Ω" },
  { id: "advB", label: "Advance motor, coil pair B", hint: "12 V off, motor unplugged, per pair.", unit: "Ω", min: 1, max: 5, expect: "1 to 5 Ω" },
  { id: "rotA", label: "Rotation motor, coil pair A", hint: "12 V off, motor unplugged, per pair.", unit: "Ω", min: 1, max: 5, expect: "1 to 5 Ω" },
  { id: "rotB", label: "Rotation motor, coil pair B", hint: "12 V off, motor unplugged, per pair.", unit: "Ω", min: 1, max: 5, expect: "1 to 5 Ω" },
  { id: "buck", label: "Buck output", hint: "Buck alone on 12 V, no load.", unit: "V", min: 5.1, max: 5.3, expect: "5.20 V (5.10 to 5.30)" },
  { id: "vrefAdv", label: "Vref, advance driver (U2)", hint: "Motors unplugged, 12 V on.", unit: "V", min: 0.75, max: 0.85, expect: "0.80 V (0.75 to 0.85)" },
  { id: "vrefRot", label: "Vref, rotation driver (U3)", hint: "Motors unplugged, 12 V on.", unit: "V", min: 0.75, max: 0.85, expect: "0.80 V (0.75 to 0.85)" },
];

/** Parse a typed reading: accepts "4.7", "4,7", "1k", "1.2 kΩ", "OL" (open line = very large). */
export function parseReading(text: string): number | null {
  const t = text.trim().replace(",", ".").replace(/\s+/g, "").replace(/[ΩVv]$/u, "").replace(/ohms?$/i, "");
  if (!t) return null;
  if (/^(ol|o\.l\.?|inf|∞)$/i.test(t)) return Infinity;
  const m = /^(-?\d+(?:\.\d+)?|-?\.\d+)([kKmM]?)$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  const mult = m[2] === "k" || m[2] === "K" ? 1e3 : m[2] === "M" ? 1e6 : m[2] === "m" ? 1e-3 : 1;
  return n * mult;
}

export type LineState = "empty" | "in" | "out" | "unreadable";
export function lineState(line: MeterLine, text: string | undefined): LineState {
  if (!text || !text.trim()) return "empty";
  const v = parseReading(text);
  if (v === null || Number.isNaN(v)) return "unreadable";
  return v >= line.min && v <= line.max ? "in" : "out";
}
