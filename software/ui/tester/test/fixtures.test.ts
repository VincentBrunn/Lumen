// The shared protocol fixtures, run against SimBoard. The firmware runs the same file against the real Proto + Bench
// on FakeHal (firmware/test/test_fixtures). A case that passes on one side and fails on the other is a failed gate.
// Runner rules: docs/bench/protocol.md section 6.
import { describe, expect, it } from "vitest";
import raw from "../../../firmware/test/fixtures/protocol-fixtures.json";
import { COMMANDS, ERROR_CODES, FW_VERSION, PROTO_VERSION, defaultConfig } from "../src/board/protocol";
import { SimBoard } from "../src/board/simBoard";
import { jsonMatch } from "./match";

interface Step {
  send?: Record<string, unknown>;
  raw?: string;
  set?: Record<string, unknown>;
  wait_ms?: number;
  repeat?: number;
  expect?: unknown[];
  never?: unknown[];
}
interface Case {
  name: string;
  init?: Record<string, unknown>;
  steps: Step[];
}
interface FixtureFile {
  format: number;
  fw: string;
  proto: number;
  boot_ms: number;
  commands: string[];
  default_cfg: unknown;
  cases: Case[];
}
const fx = raw as unknown as FixtureFile;

/** A fresh board for one case: default config, nothing stored, bench default state, init knobs, boot, boot_ms. */
function freshBoard(init?: Record<string, unknown>) {
  const board = new SimBoard({ clock: "manual", heartbeatMs: 0 });
  const rx: string[] = [];
  board.onLine((line, dir) => {
    if (dir === "rx") rx.push(line);
  });
  if (init) board.hardware.applyKnobs(init);
  board.powerOn();
  board.advance(fx.boot_ms);
  rx.length = 0;
  return { board, rx };
}

/** Returns "" when the step passes, else why it failed. */
async function runStep(board: SimBoard, rx: string[], step: Step): Promise<string> {
  const start = rx.length;
  for (let n = 0; n < (step.repeat ?? 1); n++) {
    if (step.set) board.hardware.applyKnobs(step.set);
    if (step.send) await board.sendLine(JSON.stringify(step.send));
    if (step.raw !== undefined) await board.sendLine(step.raw);
    board.advance(step.wait_ms ?? 0);
  }
  const lines = rx.slice(start);
  const events: unknown[] = [];
  for (const l of lines) {
    try {
      events.push(JSON.parse(l));
    } catch {
      return `the board emitted a line that is not JSON: ${l}`;
    }
  }
  const got = () => "\n      got:\n        " + lines.filter((l) => lines.length <= 12 || !l.includes('"ev":"io"')).join("\n        ");
  let at = 0;
  for (const pat of step.expect ?? []) {
    let found = false;
    for (; at < events.length; at++) {
      if (jsonMatch(pat, events[at])) {
        found = true;
        at++;
        break;
      }
    }
    if (!found) return `expected (in order) ${JSON.stringify(pat)}${got()}`;
  }
  for (const pat of step.never ?? []) {
    if (events.some((e) => jsonMatch(pat, e))) return `must never see ${JSON.stringify(pat)}${got()}`;
  }
  return "";
}

describe("shared protocol fixtures (firmware/test/fixtures/protocol-fixtures.json)", () => {
  it("match this protocol version", () => {
    expect(fx.format).toBe(1);
    expect(fx.fw).toBe(FW_VERSION);
    expect(fx.proto).toBe(PROTO_VERSION);
  });

  it("list exactly the SimBoard command table, which is the COMMANDS constant", () => {
    const { board } = freshBoard();
    const table = board.firmware!.commandNames();
    expect(new Set(table).size).toBe(table.length);
    expect([...table].sort()).toEqual([...fx.commands].sort());
    expect([...COMMANDS]).toEqual(table);
  });

  it("give the SimBoard default config", () => {
    const mine = defaultConfig();
    expect(jsonMatch(fx.default_cfg, mine)).toBe(true);
    expect(jsonMatch(mine, fx.default_cfg)).toBe(true);
  });

  it("send every command at least once", () => {
    const used = new Set<string>();
    for (const c of fx.cases) for (const s of c.steps) if (typeof s.send?.cmd === "string") used.add(s.send.cmd);
    for (const cmd of COMMANDS) expect(used.has(cmd), `no fixture sends ${cmd}`).toBe(true);
  });

  it("expect every reachable error code at least once (store and fault need broken hardware)", () => {
    const seen = new Set<string>();
    for (const c of fx.cases)
      for (const s of c.steps) for (const e of (s.expect ?? []) as Record<string, unknown>[]) if (e.ev === "err") seen.add(String(e.code));
    for (const code of ERROR_CODES) {
      if (code === "store" || code === "fault") continue;
      expect(seen.has(code), `no fixture expects err ${code}`).toBe(true);
    }
  });

  it("has at least 60 cases", () => {
    expect(fx.cases.length).toBeGreaterThanOrEqual(60);
  });

  for (const c of fx.cases) {
    it(`case: ${c.name}`, async () => {
      const { board, rx } = freshBoard(c.init);
      for (const [i, s] of c.steps.entries()) {
        const why = await runStep(board, rx, s);
        expect(why, `step ${i + 1} ${JSON.stringify(s.send ?? s.set ?? s.raw)}`).toBe("");
      }
    });
  }
});
