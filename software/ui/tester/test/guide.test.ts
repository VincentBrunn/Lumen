// The printable bring-up guide (docs/bench/BRINGUP.md) must match the page card for card (task 03a, T4 gate):
// every card in page order with its exact title, every verdict word, the software fix and its wiring alternative,
// every Diagnose cause and question, the card 2 meter lines, and the status words. The page's own tables are the
// source, so a change on the page fails here until the guide follows.
import { describe, expect, it } from "vitest";
import guide from "../../../docs/bench/BRINGUP.md?raw";
import { CARDS, METER_LINES } from "../src/cards/defs";
import { DIAGNOSE } from "../src/cards/diagnose";

/** The guide's text for one card: from its "## Card N: Title" heading up to the next "## " heading. */
function section(n: number, title: string): string | null {
  const head = `## Card ${n}: ${title}\n`;
  const start = guide.indexOf(head);
  if (start < 0) return null;
  const next = guide.indexOf("\n## ", start + head.length);
  return guide.slice(start, next < 0 ? undefined : next);
}

const lower = (s: string) => s.toLowerCase();
const noStop = (s: string) => s.replace(/\.$/, "");

describe("bring-up guide matches the page", () => {
  it("has one section per card, in page order, with the page's titles", () => {
    const heads = [...guide.matchAll(/^## Card (\d+): (.+)$/gm)].map((m) => `${m[1]}: ${m[2]}`);
    expect(heads).toEqual(CARDS.map((c) => `${c.n}: ${c.title}`));
  });

  for (const card of CARDS) {
    describe(`card ${card.n} ${card.title}`, () => {
      const text = section(card.n, card.title) ?? "";

      it("names every verdict with the button's own words", () => {
        expect(text).not.toBe("");
        for (const [v, words] of Object.entries(card.verdicts)) expect(text, `verdict ${v}`).toContain(`**${words}**`);
      });

      if (card.fix) {
        it("gives the software fix, its flag and the wiring alternative", () => {
          expect(text).toContain(`\`invert.${card.fix!.key}\``);
          expect(lower(text)).toContain(lower(card.fix!.what));
          expect(lower(text)).toContain(lower(noStop(card.fix!.wiring)));
        });
      }

      const diag = DIAGNOSE[card.id];
      if (diag) {
        it("lists every Diagnose cause and the question it asks", () => {
          for (const c of diag.causes) expect(text, `cause ${c.id}`).toContain(c.title);
          if (diag.ask) {
            expect(text).toContain(diag.ask.question);
            for (const o of diag.ask.options) expect(text, `option ${o.value}`).toContain(`**${o.label}**`);
          }
        });
      }
    });
  }

  it("card 2 has every meter line with its expected range and the line states", () => {
    const text = section(2, "Meter checks") ?? "";
    for (const l of METER_LINES) {
      expect(text, l.id).toContain(l.label);
      expect(text, l.id).toContain(l.expect);
    }
    // Line states on card 2 (OtherCards.tsx LINE_LOOK).
    for (const w of ["In range", "Out of range", "Not a number", "Not entered"]) expect(text).toContain(w);
  });

  it("explains every status chip and the footer", () => {
    // Status words from statusOf (src/state/findings.ts).
    for (const w of ["Not checked", "OK", "Reversed", "No response", "Fix applied: re-test", "Stopped"]) expect(guide).toContain(`**${w}**`);
    expect(guide).toContain("Student prototype, not a medical device.");
  });

  it("starts the tester and flashes the board with the commands the page and README give", () => {
    expect(guide).toContain("npm run tester");
    expect(guide).toContain("http://localhost:5300");
    // The Flash dialog's fallback (src/ui/FlashDialog.tsx UPLOAD_CMD).
    expect(guide).toContain('PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3 -t upload');
    expect(guide).toContain("Leave \"Erase device\" unticked");
  });
});
