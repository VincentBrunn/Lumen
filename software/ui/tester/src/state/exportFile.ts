// Export findings (one JSON file) and Import them back. Import restores verdicts, notes, readings and meter
// values only; the device config is in the file for the record but stays on the device.
import { CARDS, CARD_IDS, METER_LINES, lineState, type CardId, type Verdict } from "../cards/defs";
import { DEFAULT_LANDMARKS, statusOf, summarize, useFindings, verdictWord, type CardFinding, type Landmarks, type Reading } from "./findings";
import { useSession } from "./session";

export const EXPORT_FORMAT = "pm-bench-findings";
export const EXPORT_VERSION = 1;

export interface ExportCard {
  n: number;
  id: CardId;
  title: string;
  status: string;
  verdict: Verdict | null;
  verdictWords: string | null;
  at: string | null;
  note: string;
  readings: Record<string, Reading>;
  fixes: CardFinding["fixes"];
  waitingForRetest: boolean;
  reason?: string;
}

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  board: { kind: "sim" | "serial"; connected: boolean; fw: string | null; proto: number | null; reset: string | null };
  summary: string;
  cards: ExportCard[];
  meter: { id: string; label: string; reading: string; expect: string; state: string }[];
  landmarks: Landmarks;
  deviceConfig: unknown;
  deviceConfigSaved: boolean | null;
}

export function buildExport(): ExportFile {
  const f = useFindings.getState();
  const s = useSession.getState();
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    board: { kind: s.kind, connected: s.link === "open", fw: s.hello?.fw ?? null, proto: s.hello?.proto ?? null, reset: s.hello?.reset ?? null },
    summary: summarize(f.cards, f.meter).text,
    cards: CARDS.map((d) => {
      const c = f.cards[d.id];
      return {
        n: d.n,
        id: d.id,
        title: d.title,
        status: statusOf(d.id, c, f.meter).word,
        verdict: c.verdict,
        verdictWords: verdictWord(d.id, c.verdict),
        at: c.at,
        note: c.note,
        readings: c.readings,
        fixes: c.fixes,
        waitingForRetest: c.retest !== null,
        ...(c.reason ? { reason: c.reason } : {}),
      };
    }),
    meter: METER_LINES.map((l) => ({ id: l.id, label: l.label, reading: f.meter[l.id] ?? "", expect: l.expect, state: lineState(l, f.meter[l.id]) })),
    landmarks: f.landmarks,
    deviceConfig: s.cfg,
    deviceConfigSaved: s.cfg ? s.cfgSaved : null,
  };
}

export function exportFileName(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `bench-findings-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

/** Download the findings as a JSON file. */
export function downloadExport() {
  const data = buildExport();
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = exportFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return data;
}

const VERDICTS: Verdict[] = ["ok", "reversed", "dead", "stopped"];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Read an exported file back. Throws an Error with a plain message when the file is not one of ours. */
export function parseImport(text: string): { cards: Record<CardId, CardFinding>; meter: Record<string, string>; landmarks: Landmarks; exportedAt: string; count: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file is not JSON. Choose a file saved with Export findings.");
  }
  if (!isObj(raw) || raw.format !== EXPORT_FORMAT) throw new Error("That file is not a bench findings file. Choose a file saved with Export findings.");
  if (typeof raw.version !== "number" || raw.version > EXPORT_VERSION) throw new Error(`That file was saved by a newer tester (version ${String(raw.version)}).`);
  if (!Array.isArray(raw.cards)) throw new Error("That findings file has no cards.");

  const cards = Object.fromEntries(
    CARD_IDS.map((id) => [id, { verdict: null, at: null, note: "", retest: null, testedSinceFix: false, fixes: [], readings: {} } as CardFinding]),
  ) as Record<CardId, CardFinding>;
  let count = 0;
  for (const c of raw.cards) {
    if (!isObj(c) || typeof c.id !== "string" || !(CARD_IDS as readonly string[]).includes(c.id)) continue;
    const id = c.id as CardId;
    const verdict = VERDICTS.includes(c.verdict as Verdict) ? (c.verdict as Verdict) : null;
    const fixes = Array.isArray(c.fixes) ? (c.fixes.filter((x) => isObj(x) && typeof x.key === "string" && typeof x.value === "boolean") as CardFinding["fixes"]) : [];
    cards[id] = {
      verdict,
      at: typeof c.at === "string" ? c.at : null,
      note: typeof c.note === "string" ? c.note : "",
      // A fix still waiting for its re-test comes back waiting: the person has to test it again on this board.
      retest: c.waitingForRetest === true && fixes.length ? fixes[fixes.length - 1] : null,
      testedSinceFix: false,
      fixes,
      readings: isObj(c.readings) ? (c.readings as Record<string, Reading>) : {},
      ...(typeof c.reason === "string" ? { reason: c.reason } : {}),
    };
    if (verdict || cards[id].note) count++;
  }
  const meter: Record<string, string> = {};
  if (Array.isArray(raw.meter))
    for (const m of raw.meter) if (isObj(m) && typeof m.id === "string" && typeof m.reading === "string" && m.reading) meter[m.id] = m.reading;
  const lm = isObj(raw.landmarks) ? raw.landmarks : {};
  const landmarks: Landmarks = {
    plus: typeof lm.plus === "string" && lm.plus.trim() ? lm.plus : DEFAULT_LANDMARKS.plus,
    minus: typeof lm.minus === "string" && lm.minus.trim() ? lm.minus : DEFAULT_LANDMARKS.minus,
  };
  return { cards, meter, landmarks, exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "", count };
}

export function applyImport(text: string) {
  const r = parseImport(text);
  useFindings.getState().restore(r.cards, r.meter, r.landmarks);
  return r;
}
