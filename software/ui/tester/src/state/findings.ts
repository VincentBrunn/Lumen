// What the person has found: a verdict, a note and readings per card, the typed meter readings, and the
// rotation landmark words. Persisted in this browser (localStorage). The device config lives on the device.
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import type { InvertKey } from "../board";
import { CARD_IDS, METER_LINES, cardDef, lineState, type CardId, type Verdict } from "../cards/defs";

export type Reading = string | number | boolean | null;

export interface AppliedFix {
  key: InvertKey;
  /** The value the flag was set to. */
  value: boolean;
  at: string;
}

export interface CardFinding {
  verdict: Verdict | null;
  /** When the verdict was given (ISO time). */
  at: string | null;
  note: string;
  /** A fix was applied: the card waits for a new "as labelled" verdict after a re-test. */
  retest: AppliedFix | null;
  /** The card was exercised (a button, or its sensor changed) since the fix was applied. */
  testedSinceFix: boolean;
  /** Every fix applied on this card, oldest first. */
  fixes: AppliedFix[];
  /** The readings that back the verdict (last action result, live values when the verdict was given). */
  readings: Record<string, Reading>;
  /** Card 11: why the run stopped. */
  reason?: string;
}

export interface Landmarks {
  plus: string;
  minus: string;
}
export const DEFAULT_LANDMARKS: Landmarks = { plus: "top of shaft toward your right", minus: "top of shaft toward your left" };

const emptyCard = (): CardFinding => ({ verdict: null, at: null, note: "", retest: null, testedSinceFix: false, fixes: [], readings: {} });
const emptyCards = () => Object.fromEntries(CARD_IDS.map((id) => [id, emptyCard()])) as Record<CardId, CardFinding>;

interface Findings {
  cards: Record<CardId, CardFinding>;
  meter: Record<string, string>;
  landmarks: Landmarks;
  setVerdict: (id: CardId, v: Verdict | null, extra?: { readings?: Record<string, Reading>; reason?: string }) => void;
  setNote: (id: CardId, note: string) => void;
  setReadings: (id: CardId, r: Record<string, Reading>) => void;
  /** The fix is on the device: wait for a re-test. */
  fixApplied: (id: CardId, fix: AppliedFix) => void;
  /** Something happened on the card that counts as testing it again. */
  markTested: (id: CardId) => void;
  setMeter: (lineId: string, text: string) => void;
  setLandmarks: (l: Partial<Landmarks>) => void;
  clearAll: () => void;
  /** Replace verdicts, notes, readings and meter values (Import). */
  restore: (cards: Record<CardId, CardFinding>, meter: Record<string, string>, landmarks?: Landmarks) => void;
}

/** localStorage that never throws (private windows, blocked site data). */
const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* the page still works; findings just are not kept */
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

const now = () => new Date().toISOString();

export const useFindings = create<Findings>()(
  persist(
    (set) => ({
      cards: emptyCards(),
      meter: {},
      landmarks: DEFAULT_LANDMARKS,
      setVerdict: (id, v, extra = {}) =>
        set((s) => {
          const c = s.cards[id];
          const next: CardFinding = {
            ...c,
            verdict: v,
            at: v ? now() : null,
            readings: extra.readings ? { ...c.readings, ...extra.readings } : c.readings,
            reason: v === "stopped" ? extra.reason ?? c.reason : undefined,
          };
          // Any new verdict ends the wait for a re-test. The page only offers "as labelled" during the wait once
          // the card was exercised again (testedSinceFix), so OK always follows a real re-test.
          if (v !== null && c.retest) {
            next.retest = null;
            next.testedSinceFix = false;
          }
          return { cards: { ...s.cards, [id]: next } };
        }),
      setNote: (id, note) => set((s) => ({ cards: { ...s.cards, [id]: { ...s.cards[id], note } } })),
      setReadings: (id, r) => set((s) => ({ cards: { ...s.cards, [id]: { ...s.cards[id], readings: { ...s.cards[id].readings, ...r } } } })),
      fixApplied: (id, fix) =>
        set((s) => ({
          cards: { ...s.cards, [id]: { ...s.cards[id], verdict: null, at: null, retest: fix, testedSinceFix: false, fixes: [...s.cards[id].fixes, fix] } },
        })),
      markTested: (id) =>
        set((s) => (s.cards[id].retest && !s.cards[id].testedSinceFix ? { cards: { ...s.cards, [id]: { ...s.cards[id], testedSinceFix: true } } } : s)),
      setMeter: (lineId, text) => set((s) => ({ meter: { ...s.meter, [lineId]: text } })),
      setLandmarks: (l) => set((s) => ({ landmarks: { ...s.landmarks, ...l } })),
      clearAll: () => set({ cards: emptyCards(), meter: {} }),
      restore: (cards, meter, landmarks) => set((s) => ({ cards, meter, landmarks: landmarks ?? s.landmarks })),
    }),
    {
      name: "pm-tester-findings",
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ cards: s.cards, meter: s.meter, landmarks: s.landmarks }),
      // Old or partial saves: fill in anything missing so every card always has a full record.
      merge: (saved, cur) => {
        const p = (saved ?? {}) as Partial<Findings>;
        const cards = emptyCards();
        for (const id of CARD_IDS) cards[id] = { ...cards[id], ...(p.cards?.[id] ?? {}) };
        return { ...cur, cards, meter: { ...(p.meter ?? {}) }, landmarks: { ...DEFAULT_LANDMARKS, ...(p.landmarks ?? {}) } };
      },
    },
  ),
);

// ---------------------------------------------------------------- status
/** What the status chip says. Each kind has its own colour, icon and word. */
export type StatusKind = "unchecked" | "ok" | "reversed" | "dead" | "retest" | "attention";

export interface CardStatus {
  kind: StatusKind;
  /** The chip word. */
  word: string;
}

export function meterSummary(meter: Record<string, string>) {
  let filled = 0;
  let out = 0;
  for (const l of METER_LINES) {
    const st = lineState(l, meter[l.id]);
    if (st === "in") filled++;
    if (st === "out" || st === "unreadable") {
      filled++;
      out++;
    }
  }
  return { filled, out, total: METER_LINES.length };
}

export function statusOf(id: CardId, c: CardFinding, meter: Record<string, string>): CardStatus {
  if (id === "meter") {
    const m = meterSummary(meter);
    if (m.out > 0) return { kind: "attention", word: m.out === 1 ? "1 out of range" : `${m.out} out of range` };
    if (m.filled === m.total) return { kind: "ok", word: "OK" };
    return { kind: "unchecked", word: m.filled ? `${m.filled} of ${m.total} entered` : "Not checked" };
  }
  if (c.retest) return { kind: "retest", word: "Fix applied: re-test" };
  switch (c.verdict) {
    case "ok":
      return { kind: "ok", word: "OK" };
    case "reversed":
      return { kind: "reversed", word: "Reversed" };
    case "dead":
      return { kind: "dead", word: "No response" };
    case "stopped":
      return { kind: "attention", word: "Stopped" };
    default:
      return { kind: "unchecked", word: "Not checked" };
  }
}

export interface Summary {
  checked: number;
  ok: number;
  reversed: number;
  dead: number;
  retest: number;
  attention: number;
  total: number;
  text: string;
}

export function summarize(cards: Record<CardId, CardFinding>, meter: Record<string, string>): Summary {
  const s = { checked: 0, ok: 0, reversed: 0, dead: 0, retest: 0, attention: 0, total: CARD_IDS.length };
  for (const id of CARD_IDS) {
    const k = statusOf(id, cards[id], meter).kind;
    if (k !== "unchecked") s.checked++;
    if (k !== "unchecked") s[k]++;
  }
  const parts = [`${s.checked} of ${s.total} checked`];
  if (s.reversed) parts.push(`${s.reversed} reversed`);
  if (s.dead) parts.push(`${s.dead} no response`);
  if (s.retest) parts.push(`${s.retest} to re-test`);
  if (s.attention) parts.push(`${s.attention} need${s.attention === 1 ? "s" : ""} attention`);
  return { ...s, text: parts.join(" · ") };
}

/** The verdict words of a card, for the export and the guide. */
export const verdictWord = (id: CardId, v: Verdict | null) => (v ? cardDef(id).verdicts[v] ?? v : null);
