// One test per injectable fault (PART_FAULTS in src/sim/hardware.ts). Each test drives the SimBoard through the
// Board interface the page uses and checks what the page would see (events, io) and what a person at the bench
// would see (`physical()`). For "reversed" faults it also checks that the software fix puts it right.
import { describe, expect, it } from "vitest";
import { BoardError, applyFlag } from "../src/board/board";
import { PART_FAULTS, SIM_PHYS, type FaultKind, type SimPart } from "../src/sim/hardware";
import { act, alive, io, openSim } from "./helpers";

type Check = () => Promise<void>;
const cases = new Map<string, Check>();
const fault = (part: SimPart, kind: FaultKind, fn: Check) => cases.set(`${part}.${kind}`, fn);

// --------------------------------------------------------------------- board
fault("board", "dead", async () => {
  for (const dead of [false, true]) {
    const { board } = await openSim({ faults: dead ? { board: "dead" } : {} });
    let lit = false;
    board.onPhysical((p) => (lit ||= p.led));
    const r = await act(board, "bench.identify", {}, 3200);
    expect(r.end).toMatchObject({ ev: "done", what: "identify" }); // the firmware cannot tell
    expect(lit).toBe(!dead);
  }
});

// ------------------------------------------------------------------- drivers
fault("enable", "reversed", async () => {
  const { board } = await openSim({ faults: { enable: "reversed" } });
  expect(board.physical().driversLive).toBe(true); // locks while the firmware says "released"
  await board.request("bench.enable", { on: true });
  expect((await io(board)).en).toBe(true);
  expect(board.physical().driversLive).toBe(false);
  await board.request("bench.enable", { on: false });
  await applyFlag(board, "invert.enable", true);
  expect(board.physical().driversLive).toBe(false);
  await board.request("bench.enable", { on: true });
  expect(board.physical().driversLive).toBe(true);
});

fault("enable", "dead", async () => {
  const { board } = await openSim({ faults: { enable: "dead" } });
  await board.request("bench.enable", { on: true });
  expect(board.physical().driversLive).toBe(false);
  const r = await act(board, "bench.adv", { dir: "toward", mm: 2 }, 1500);
  expect(r.end).toMatchObject({ ev: "done", moved: 2 }); // steps went out...
  expect(board.physical().adv.mm).toBe(SIM_PHYS.ADV_START_MM); // ...nothing moved
  expect(board.physical().adv.feel).toBe("free");
});

// -------------------------------------------------------------------- motors
for (const part of ["adv", "rot"] as const) {
  const isAdv = part === "adv";
  const cmd = isAdv ? "bench.adv" : "bench.rot";
  const plus = isAdv ? { dir: "toward", mm: 5 } : { dir: "plus", deg: 15 };
  const amount = isAdv ? 5 : 15;
  const start = isAdv ? SIM_PHYS.ADV_START_MM : SIM_PHYS.ROT_START_DEG;
  const where = (b: Awaited<ReturnType<typeof openSim>>["board"]) => (isAdv ? b.physical().adv.mm : b.physical().rot.deg);
  const key = isAdv ? "invert.advDir" : "invert.rotDir";

  fault(part, "reversed", async () => {
    const { board } = await openSim({ faults: { [part]: "reversed" } });
    const r = await act(board, cmd, plus, 3000);
    expect(r.end).toMatchObject({ ev: "done" });
    expect(Math.abs((r.end.moved as number) - amount)).toBeLessThan(0.03); // rotation is quantised to 0.028 deg
    expect(where(board)).toBeCloseTo(start - amount, 1); // went the other way
    await board.stop();
    await applyFlag(board, key, true);
    await act(board, cmd, plus, 3000);
    expect(where(board)).toBeCloseTo(start, 1); // the same button now goes the labelled way
    const after = await io(board);
    // The flip also re-reads the steps already taken, so the page's net count now matches the machine:
    // first move went physically the other way (-amount), the second the labelled way (+amount).
    expect(isAdv ? after.adv.mm : after.rot.deg).toBeCloseTo(0, 1);
  });

  fault(part, "dead", async () => {
    const { board } = await openSim({ faults: { [part]: "dead" } });
    const p = board.action(cmd, plus);
    alive(board, 300);
    expect(isAdv ? board.physical().adv.feel : board.physical().rot.feel).toBe("free");
    alive(board, 2700);
    expect((await p).end).toMatchObject({ ev: "done" });
    expect(where(board)).toBe(start);
  });

  fault(part, "splitCoil", async () => {
    const { board } = await openSim({ faults: { [part]: "splitCoil" } });
    const p = board.action(cmd, plus);
    alive(board, 300);
    expect(isAdv ? board.physical().adv.feel : board.physical().rot.feel).toBe("buzzing");
    alive(board, 2700);
    await p;
    expect(where(board)).toBe(start);
  });
}

// --------------------------------------------------------------------- servo
fault("servo", "reversed", async () => {
  const { board } = await openSim({ faults: { servo: "reversed" } });
  await board.request("bench.servo.attach");
  await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
  expect(board.physical().servo.hornDeg).toBeCloseTo(-5, 1); // "tip out" pulled the tip in
  await board.request("bench.servo.release");
  await applyFlag(board, "invert.servo", true);
  await board.request("bench.servo.attach");
  await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
  await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
  expect(board.physical().servo.hornDeg).toBeCloseTo(5, 1); // now "tip out" goes out: -5, then 0, then +5
  expect((await io(board)).servo.us).toBe(1450); // mirrored pulse about 1500 us
});

fault("servo", "dead", async () => {
  const { board } = await openSim({ faults: { servo: "dead" } });
  await board.request("bench.servo.attach");
  const r = await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
  expect(r.end).toMatchObject({ ev: "done", us: 1550 });
  expect(board.physical().servo.hornDeg).toBe(0);
  expect(board.physical().servo.pulses).toBe(false);
});

// --------------------------------------------------------------- home inputs
for (const part of ["advHome", "rotHome"] as const) {
  const handKey = part === "advHome" ? "advSwitch" : "rotVane";
  const key = part === "advHome" ? "invert.advHome" : "invert.rotHome";
  const state = async (b: Awaited<ReturnType<typeof openSim>>["board"]) => (await io(b))[part];

  fault(part, "reversed", async () => {
    const { board } = await openSim({ faults: { [part]: "reversed" } });
    expect((await state(board)).on).toBe(true); // reads active with nothing there
    board.setHand({ [handKey]: true });
    alive(board, 50);
    expect((await state(board)).on).toBe(false);
    board.setHand({ [handKey]: false });
    alive(board, 50);
    await applyFlag(board, key, true);
    const before = await state(board);
    expect(before.on).toBe(false);
    board.setHand({ [handKey]: true });
    alive(board, 50);
    const s = await state(board);
    expect(s.on).toBe(true);
    expect(s.n).toBe(before.n + 1); // one press, one count
  });

  fault(part, "dead", async () => {
    const { board } = await openSim({ faults: { [part]: "dead" } });
    for (const h of [true, false, true]) {
      board.setHand({ [handKey]: h });
      alive(board, 50);
    }
    const s = await state(board);
    expect(s).toMatchObject({ raw: 0, on: false, n: 0 });
  });

  fault(part, "stuck", async () => {
    const { board } = await openSim({ faults: { [part]: "stuck" } });
    const s = await state(board);
    expect(s).toMatchObject({ raw: 1, on: true });
    board.setHand({ [handKey]: true });
    alive(board, 50);
    board.setHand({ [handKey]: false });
    alive(board, 50);
    expect((await state(board)).on).toBe(true);
    if (part === "advHome") {
      // The home guard trusts the input: "away from phantom" is refused while it reads pressed.
      await expect(board.request("bench.adv", { dir: "away", mm: 1 })).rejects.toMatchObject({ code: "home_pressed" });
    }
  });
}

// ----------------------------------------------------------------- load cell
fault("force", "reversed", async () => {
  const { board } = await openSim({ faults: { force: "reversed" } });
  await act(board, "bench.tare", {}, 400);
  board.setHand({ tipPushN: 1 });
  alive(board, 100);
  expect((await io(board)).force.val).toBeLessThan(-10000); // falls when pushed
  board.setHand({ tipPushN: 0 });
  await applyFlag(board, "invert.force", true);
  board.setHand({ tipPushN: 1 });
  alive(board, 100);
  expect((await io(board)).force.val).toBeGreaterThan(10000);
});

fault("force", "dead", async () => {
  const { board } = await openSim({ faults: { force: "dead" } });
  await act(board, "bench.tare", {}, 400);
  board.setHand({ tipPushN: 2 });
  alive(board, 100);
  const f = (await io(board)).force;
  expect(f.ok).toBe(true);
  expect(f.val).toBe(0);
});

fault("force", "noisy", async () => {
  for (const noisy of [false, true]) {
    const { board } = await openSim({ faults: noisy ? { force: "noisy" } : {} });
    alive(board, 500);
    const f = (await io(board)).force;
    if (noisy) expect(f.noise).toBeGreaterThan(500);
    else expect(f.noise).toBe(0);
    expect(f.sps === 0 || (f.sps >= 78 && f.sps <= 81)).toBe(true);
  }
});

fault("force", "notReady", async () => {
  // A working HX711 reads DOUT high too: the firmware takes each sample within a pass and the clock sends DOUT high
  // again, so the pin level cannot tell the two apart. The sample rate can.
  {
    const { board } = await openSim();
    alive(board, 1500);
    await board.request("bench.debug", { on: true });
    for (let i = 0; i < 10; i++) {
      board.advance(37); // not a multiple of the 12.5 ms sample period
      const s = await io(board);
      expect(s.force.ok).toBe(true);
      expect(s.pins?.["12"]).toBe(1);
    }
    expect((await io(board)).force.sps).toBeGreaterThanOrEqual(78);
  }
  const { board, events } = await openSim({ faults: { force: "notReady" } });
  alive(board, 700);
  expect((await io(board)).force.ok).toBe(false);
  expect(events.filter((e) => e.ev === "error" && e.code === "hx711_not_ready")).toHaveLength(1);
  const err = await board.request("bench.tare").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(BoardError);
  expect(err).toMatchObject({ code: "not_ready" });
  await board.request("bench.debug", { on: true });
  expect((await io(board)).pins?.["12"]).toBe(1); // DOUT never goes low
});

fault("force", "railed", async () => {
  const { board } = await openSim({ faults: { force: "railed" } });
  alive(board, 100);
  expect((await io(board)).force).toMatchObject({ ok: true, raw: 8388607, rail: true });
});

// ------------------------------------------------------------- depth encoder
const tipOut = async (board: Awaited<ReturnType<typeof openSim>>["board"]) => {
  await board.request("bench.servo.attach");
  await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
  alive(board, 50);
};

fault("depth", "reversed", async () => {
  const { board } = await openSim({ faults: { depth: "reversed" } });
  await tipOut(board);
  expect((await io(board)).depth.deg).toBeLessThan(-4); // falls as the tip goes out
  await applyFlag(board, "invert.depth", true);
  expect((await io(board)).depth.deg).toBeGreaterThan(4);
});

fault("depth", "dead", async () => {
  const { board } = await openSim({ faults: { depth: "dead" } });
  await tipOut(board);
  expect((await io(board)).depth).toMatchObject({ ok: true, mag: "ok", raw: 1000, deg: 0 });
});

fault("depth", "noisy", async () => {
  const { board } = await openSim({ faults: { depth: "noisy" } });
  const raws = new Set<number>();
  for (let i = 0; i < 20; i++) {
    alive(board, 25);
    raws.add((await io(board)).depth.raw);
  }
  expect(raws.size).toBeGreaterThan(2);
});

fault("depth", "missing", async () => {
  const { board, events } = await openSim({ faults: { depth: "missing" } });
  alive(board, 600);
  expect(events.filter((e) => e.ev === "error" && e.code === "as5600_missing")).toHaveLength(1);
  expect((await io(board)).depth).toMatchObject({ ok: false, mag: "none" });
  const scan = await act(board, "bench.i2c.scan", {}, 300);
  expect(scan.end).toMatchObject({ ev: "i2c", bus: "ok", found: [] });
});

fault("depth", "busStuck", async () => {
  const { board, events } = await openSim({ faults: { depth: "busStuck" } });
  alive(board, 600);
  expect(events.some((e) => e.ev === "error" && e.code === "i2c_bus")).toBe(true);
  const scan = await act(board, "bench.i2c.scan", {}, 300);
  expect(scan.end).toMatchObject({ ev: "i2c", bus: "stuck", found: [] });
  await board.request("bench.debug", { on: true });
  expect((await io(board)).pins).toMatchObject({ "8": 0, "9": 0 });
});

fault("depth", "noMagnet", async () => {
  const { board } = await openSim({ faults: { depth: "noMagnet" } });
  alive(board, 100);
  expect((await io(board)).depth).toMatchObject({ ok: true, mag: "none" });
  const scan = await act(board, "bench.i2c.scan", {}, 300);
  expect(scan.end).toMatchObject({ found: [0x36] }); // the chip answers; the magnet is the problem
});

// -------------------------------------------------------------------- runner
describe("SimBoard fault injection", () => {
  it("has exactly one test per fault in PART_FAULTS", () => {
    const declared = Object.entries(PART_FAULTS).flatMap(([part, list]) => list.map((f) => `${part}.${f.kind}`));
    expect([...cases.keys()].sort()).toEqual(declared.sort());
  });

  it("a fault that does not apply to the part is refused", async () => {
    const { board } = await openSim();
    expect(() => board.setFault("board", "reversed")).toThrow();
  });

  it("with no faults every part does what its label says", async () => {
    const { board } = await openSim();
    await act(board, "bench.adv", { dir: "toward", mm: 5 }, 3000);
    expect(board.physical().adv.mm).toBeCloseTo(SIM_PHYS.ADV_START_MM + 5, 2);
    await act(board, "bench.rot", { dir: "plus", deg: 15 }, 2000);
    expect(board.physical().rot.deg).toBeCloseTo(SIM_PHYS.ROT_START_DEG + 15, 1);
    await board.request("bench.servo.attach");
    await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
    expect(board.physical().servo.hornDeg).toBeCloseTo(5, 1);
    alive(board, 50);
    const s = await io(board);
    expect(s.depth.deg).toBeGreaterThan(4);
    await act(board, "bench.tare", {}, 400);
    board.setHand({ tipPushN: 1, advSwitch: true, rotVane: true });
    alive(board, 100);
    const t = await io(board);
    expect(t.force.val).toBeGreaterThan(10000);
    expect(t.advHome).toMatchObject({ on: true, n: 1 });
    expect(t.rotHome).toMatchObject({ on: true, n: 1 });
  });

  for (const [name, fn] of cases) it(`fault ${name}`, fn);
});
