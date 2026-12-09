// The Board layer: ids, acks, errors, action ends, stop, heartbeat, reboot, close. Run on SimBoard.
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardError, getConfig, readIo, readPins } from "../src/board/board";
import { SimBoard } from "../src/board/simBoard";
import { MemoryStore } from "../src/sim/firmware";
import { SIM_PHYS } from "../src/sim/hardware";
import { act, alive, io, openSim } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
});

describe("Board requests", () => {
  it("open says hello and reports the firmware", async () => {
    const { board } = await openSim();
    const st = board.status.getState();
    expect(st.link).toBe("open");
    expect(st.hello).toMatchObject({ ev: "hello", fw: "0.1.0", proto: 1, mode: "bench", reset: "poweron" });
  });

  it("request resolves on the ack with the data events that came before it", async () => {
    const { board } = await openSim();
    const r = await board.request("cfg.get");
    expect(r.ack).toMatchObject({ ev: "ack", id: r.id, ok: true });
    expect(r.data).toHaveLength(1);
    expect(r.data[0]).toMatchObject({ ev: "cfg", id: r.id, saved: true });
    expect((await getConfig(board)).cfg.invert.advDir).toBe(false);
  });

  it("an err reply rejects with a BoardError carrying the firmware's code", async () => {
    const { board } = await openSim();
    const e = await board.request("bench.adv", { dir: "toward", mm: 11 }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BoardError);
    expect(e).toMatchObject({ code: "out_of_range", cmd: "bench.adv" });
  });

  it("ids are unique and every reply finds its own request", async () => {
    const { board } = await openSim();
    const rs = await Promise.all([board.request("ping"), board.request("bench.read"), board.request("cfg.get")]);
    expect(new Set(rs.map((r) => r.id)).size).toBe(3);
    expect(rs[1].data[0].ev).toBe("io");
    expect(rs[2].data[0].ev).toBe("cfg");
  });

  it("action resolves on the event that ends it", async () => {
    const { board } = await openSim();
    const r = await act(board, "bench.adv", { dir: "toward", mm: 1 }, 1000);
    expect(r.end).toMatchObject({ ev: "done", id: r.reply.id, what: "adv", moved: 1 });
    const t = await act(board, "bench.tare", {}, 400);
    expect(t.end).toMatchObject({ ev: "tare", offset: 84000, n: 16 });
    const s = await act(board, "bench.i2c.scan", {}, 300);
    expect(s.end).toMatchObject({ ev: "i2c", bus: "ok", found: [0x36] });
  });

  it("stop ends a running action with stopped and releases the drivers", async () => {
    const { board } = await openSim();
    const p = board.action("bench.adv", { dir: "toward", mm: 10 });
    alive(board, 400);
    await board.stop();
    const r = await p;
    expect(r.end).toMatchObject({ ev: "stopped", reason: "stop", what: "adv" });
    expect((await io(board)).en).toBe(false);
    expect(board.physical().driversLive).toBe(false);
  });

  it("a refused action rejects at once and does not wait for an end", async () => {
    const { board } = await openSim();
    await expect(board.action("bench.servo", { dir: "out", deg: 1 })).rejects.toMatchObject({ code: "not_attached" });
  });

  it("requests before open are refused without touching the board", async () => {
    const board = new SimBoard({ clock: "manual", heartbeatMs: 0 });
    await expect(board.request("ping")).rejects.toMatchObject({ code: "not_open" });
  });

  it("a write that fails rejects the request with the transport's reason", async () => {
    const { board } = await openSim();
    board.powerOff(); // the board went dark mid-session
    await expect(board.request("ping")).rejects.toMatchObject({ code: "no_power" });
  });

  it("a board restart rejects what was waiting and counts the reboot", async () => {
    const { board, events } = await openSim();
    const p = board.action("bench.adv", { dir: "toward", mm: 10 }).catch((e: unknown) => e);
    alive(board, 300);
    board.powerOn("brownout");
    expect(await p).toMatchObject({ code: "reset" });
    expect(board.status.getState().reboots).toBe(1);
    expect(events.at(-1)).toMatchObject({ ev: "boot", reset: "brownout" });
  });

  it("lines that are not JSON objects reach onLine and are otherwise ignored", async () => {
    const { board } = await openSim();
    const lines: string[] = [];
    board.onLine((l, d) => d === "rx" && lines.push(l));
    await board.sendLine("not json");
    expect(lines.at(-1)).toContain('"code":"bad_json"');
  });

  it("pins lists the 12 assigned pins in wiring order", async () => {
    const { board } = await openSim();
    const p = await readPins(board);
    expect(p.pins.map((x) => x.gpio)).toEqual([4, 5, 6, 7, 15, 16, 18, 8, 9, 12, 13, 14]);
  });
});

describe("Board heartbeat and close", () => {
  it("the automatic ping keeps an energised board alive; without it the firmware lets go after 2 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
    for (const heartbeatMs of [500, 0]) {
      const board = new SimBoard({ clock: "realtime", heartbeatMs });
      const events: string[] = [];
      board.onEvent((e) => events.push(`${e.ev}:${String(e.reason ?? "")}`));
      const opening = board.open();
      await vi.advanceTimersByTimeAsync(20);
      await opening;
      await board.request("bench.enable", { on: true });
      await vi.advanceTimersByTimeAsync(5000);
      if (heartbeatMs) expect(events).not.toContain("released:heartbeat");
      else expect(events).toContain("released:heartbeat");
      await board.close();
    }
  });

  it("close rejects waiting actions, and the board lets go 2 s later as if the cable was pulled", async () => {
    const { board } = await openSim();
    const p = board.action("bench.adv", { dir: "toward", mm: 10 }).catch((e: unknown) => e);
    alive(board, 300);
    await board.close();
    expect(await p).toMatchObject({ code: "closed" });
    expect(board.status.getState().link).toBe("closed");
    expect(board.physical().driversLive).toBe(false);
  });

  it("the device config survives a sim power cycle when saved", async () => {
    const store = new MemoryStore();
    const a = await openSim({ store });
    await a.board.request("cfg.set", { key: "invert.rotDir", value: true });
    await a.board.request("cfg.save");
    await a.board.close();
    const b = await openSim({ store });
    expect((await getConfig(b.board)).cfg.invert.rotDir).toBe(true);
    expect((await getConfig(b.board)).saved).toBe(true);
  });

  it("cfg.save reports a store failure as err store", async () => {
    const store = new MemoryStore();
    store.failSave = true;
    const { board } = await openSim({ store });
    await expect(board.request("cfg.save")).rejects.toMatchObject({ code: "store" });
  });
});

describe("SimBoard machine model", () => {
  it("running away from the phantom into the home switch stops the move (reason home)", async () => {
    const { board } = await openSim();
    let end: unknown = null;
    for (let i = 0; i < 4 && !end; i++) {
      const r = await act(board, "bench.adv", { dir: "away", mm: 10 }, 6000);
      if (r.end.ev === "stopped") end = r.end;
    }
    expect(end).toMatchObject({ ev: "stopped", reason: "home", what: "adv" });
    const s = await readIo(board);
    expect(s.advHome).toMatchObject({ raw: 1, on: true, n: 1 });
    expect(board.physical().adv.mm).toBeLessThanOrEqual(0);
    expect(board.physical().adv.mm).toBeGreaterThan(-SIM_PHYS.ADV_OVERTRAVEL_MM);
    await expect(board.request("bench.adv", { dir: "away", mm: 1 })).rejects.toMatchObject({ code: "home_pressed" });
  });

  it("one ring passes the rotation vane once", async () => {
    const { board } = await openSim();
    for (let i = 0; i < 12; i++) await act(board, "bench.rot", { dir: "plus", deg: 30, speed: 30 }, 1400);
    const s = await readIo(board);
    // 30 deg is 1066.67 microsteps, rounded to 1067 per command: 12 of them make 360.11 deg.
    expect(s.rot.deg).toBeCloseTo(12 * (1067 / (12800 / 360)), 2);
    expect(s.rotHome.n).toBe(1);
    expect(board.physical().rot.deg).toBeCloseTo(SIM_PHYS.ROT_START_DEG + s.rot.deg, 2);
  });

  it("the servo stalls against the rack end and the encoder stops there", async () => {
    const { board } = await openSim();
    await board.request("bench.servo.attach");
    for (let i = 0; i < 10; i++) await act(board, "bench.servo", { dir: "out", deg: 5 }, 400);
    expect(board.physical().servo.stalled).toBe(true);
    expect(board.physical().servo.hornDeg).toBe(SIM_PHYS.RACK_OUT_DEG);
    alive(board, 50);
    expect((await io(board)).depth.deg).toBeCloseTo(SIM_PHYS.RACK_OUT_DEG, 0);
  });
});
