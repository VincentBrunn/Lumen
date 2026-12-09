// SimBoard: the Board interface over SimFirmware on SimHardware. The tester runs on it with no hardware at all.
//
// Time: in "realtime" mode a timer advances the simulated board by the wall-clock time that passed (1 ms firmware
// ticks, like the real loop). In "manual" mode nothing moves until you call `advance(ms)`; tests use that.
// Lines go both ways as text, through the same 512-byte line splitter as on the board.
import { BoardBase, BoardError, type BoardBaseOptions } from "./board";
import type { HelloEvent } from "./protocol";
import { MemoryStore, SimFirmware, type ConfigStore } from "../sim/firmware";
import { SimHardware, type FaultKind, type FaultMap, type Hand, type PhysicalState, type SimPart } from "../sim/hardware";

export interface SimBoardOptions extends BoardBaseOptions {
  /** Where the device config is kept between sim power cycles. Default: in memory. */
  store?: ConfigStore;
  clock?: "realtime" | "manual";
  /** Faults present from the start. */
  faults?: FaultMap;
}

/** Real time is followed at most this far per timer callback (a backgrounded tab gets few callbacks). */
const MAX_CATCH_UP_MS = 1000;

export class SimBoard extends BoardBase {
  readonly kind = "sim" as const;
  readonly hardware = new SimHardware();
  readonly store: ConfigStore;
  private fw: SimFirmware | null = null;
  private readonly clock: "realtime" | "manual";
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastWall = 0;
  private outbox: string[] = [];
  private flushing = false;
  private physFns = new Set<(p: PhysicalState) => void>();

  constructor(opts: SimBoardOptions = {}) {
    super("sim", opts);
    this.store = opts.store ?? new MemoryStore();
    this.clock = opts.clock ?? "realtime";
    for (const [part, kind] of Object.entries(opts.faults ?? {})) this.hardware.setFault(part as SimPart, kind ?? null);
  }

  /** The firmware model (null until powered). For tests and the sim panel. */
  get firmware() {
    return this.fw;
  }
  get powered() {
    return this.fw !== null;
  }

  /** Apply power (or press reset): the firmware boots and says `boot`. The machine stays where it is. */
  powerOn(reason = "poweron") {
    this.hardware.resetElectronics(reason);
    this.fw = new SimFirmware({ raw: this.hardware, store: this.store, sink: (l) => this.outbox.push(l) });
    this.fw.boot();
    this.flush();
  }

  /** Cut power: the firmware stops, nothing is energised. */
  powerOff() {
    this.fw = null;
    this.hardware.resetElectronics(this.hardware.resetReason);
  }

  async open(): Promise<HelloEvent> {
    this.setStatus({ link: "opening", error: null, hello: null });
    if (!this.fw) this.powerOn();
    this.startClock();
    try {
      const hello = await this.handshake(1, 1500);
      this.setStatus({ link: "open", hello });
      this.startHeartbeat();
      return hello;
    } catch (e) {
      this.stopClock();
      const err = e instanceof BoardError ? e : new BoardError("open_failed", String(e));
      this.setStatus({ link: "closed", error: { code: err.code, msg: err.message } });
      throw err;
    }
  }

  /** Like unplugging the cable: the board keeps running, and its heartbeat stops anything energised 2 s later. */
  async close() {
    this.stopHeartbeat();
    this.failAll(new BoardError("closed", "The connection was closed."));
    this.setStatus({ link: "closed" });
    if (this.fw) this.run(2100);
    this.stopClock();
  }

  protected writeRaw(line: string) {
    if (!this.fw) throw new BoardError("no_power", "The simulated board is not powered.");
    this.fw.feed(line + "\n");
    this.flush();
  }

  /** Manual clock: let `ms` of board time pass (1 ms loop passes). Also usable in realtime mode for jumps. */
  advance(ms: number) {
    this.run(ms);
  }

  private run(ms: number) {
    if (!this.fw) {
      this.hardware.advance(ms);
      return;
    }
    for (let i = 0; i < ms; i++) {
      this.hardware.advance(1);
      this.fw.tick();
    }
    this.flush();
    if (this.physFns.size) {
      const p = this.hardware.physical();
      for (const fn of this.physFns) fn(p);
    }
  }

  /** Hand device lines to the host side outside any firmware call (a listener may send the next command). */
  private flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.outbox.length) this.receiveLine(this.outbox.shift()!);
    } finally {
      this.flushing = false;
    }
  }

  private startClock() {
    if (this.clock !== "realtime" || this.timer) return;
    this.lastWall = performance.now();
    this.timer = setInterval(() => {
      const t = performance.now();
      const ms = Math.min(MAX_CATCH_UP_MS, Math.floor(t - this.lastWall));
      if (ms <= 0) return;
      this.lastWall += ms;
      if (t - this.lastWall > MAX_CATCH_UP_MS) this.lastWall = t; // fell far behind: drop the gap
      this.run(ms);
    }, 10);
  }
  private stopClock() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---------------------------------------------------------------- the bench
  setFault(part: SimPart, kind: FaultKind | null) {
    this.hardware.setFault(part, kind);
  }
  clearFaults() {
    this.hardware.faults = {};
  }
  /** What a person does with their hands: hold the home switch, put a card in the slot, push the tip. */
  setHand(h: Partial<Hand>) {
    this.hardware.hand = { ...this.hardware.hand, ...h };
  }
  /** What you would see and feel at the bench. */
  physical(): PhysicalState {
    return this.hardware.physical();
  }
  /** Called after every slice of simulated time. */
  onPhysical(fn: (p: PhysicalState) => void) {
    this.physFns.add(fn);
    return () => void this.physFns.delete(fn);
  }
}
