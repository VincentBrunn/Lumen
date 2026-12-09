// The Board: what the tester page talks to. Two implementations with the same interface:
//   SerialBoard - the real ESP32-S3 over native Web Serial (Chrome), see serialBoard.ts
//   SimBoard    - the firmware model on a pretend bench with injectable faults, see simBoard.ts
// The page never knows which one it has. Protocol: docs/bench/protocol.md.
import { createStore, type StoreApi } from "zustand/vanilla";
import {
  COMPLETION_EVENTS,
  parseDeviceLine,
  type AckEvent,
  type CfgEvent,
  type CommandName,
  type ConfigKey,
  type DeviceConfig,
  type DeviceEvent,
  type HelloEvent,
  type IoEvent,
  type PinsEvent,
} from "./protocol";

export type BoardKind = "sim" | "serial";
/** closed: not connected. opening: port open, waiting for hello. open: talking. lost: the link died under us. */
export type LinkState = "closed" | "opening" | "open" | "lost";

export interface BoardStatus {
  kind: BoardKind;
  link: LinkState;
  /** The hello reply of this session (firmware version, reset reason). */
  hello: HelloEvent | null;
  /** Why the link is lost or opening failed. */
  error: { code: string; msg: string } | null;
  /** Times the board restarted during this session (a `boot` event arrived). */
  reboots: number;
}

/** A refused command (`{"ev":"err"}`), or a link problem (codes `timeout`, `closed`, `reset`, `not_open`, ...). */
export class BoardError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly cmd?: string,
    readonly id?: number | null,
  ) {
    super(message);
    this.name = "BoardError";
  }
}

/** The ack of a command plus the data events (hello, cfg, io, pins) that came before it with the same id. */
export interface Reply {
  id: number;
  ack: AckEvent;
  data: DeviceEvent[];
}

/** A started action: its reply, then the event that ended it (done, stopped, error, tare or i2c). */
export interface ActionResult {
  reply: Reply;
  end: DeviceEvent;
}

export interface SendOptions {
  /** How long to wait for the ack (request) or for the end event (action). */
  timeoutMs?: number;
}

export type LineDirection = "rx" | "tx";

export interface Board {
  readonly kind: BoardKind;
  readonly status: StoreApi<BoardStatus>;
  /** Connect and say hello. SerialBoard must be called from a click (Chrome shows the port picker). */
  open(): Promise<HelloEvent>;
  close(): Promise<void>;
  /** Send a command and wait for its ack. Rejects with BoardError on `err`, timeout or a lost link. */
  request(cmd: CommandName, args?: Record<string, unknown>, opts?: SendOptions): Promise<Reply>;
  /** Send a command that takes time and wait until it ends (`done`, `stopped`, `error`, `tare`, `i2c`). */
  action(cmd: CommandName, args?: Record<string, unknown>, opts?: SendOptions): Promise<ActionResult>;
  /** Stop everything at once. Never refused by the firmware; resolves on its ack. */
  stop(): Promise<void>;
  /** Write one raw line (debug console). No id handling. */
  sendLine(text: string): Promise<void>;
  /** Every parsed event from the device. Returns an unsubscribe function. */
  onEvent(fn: (ev: DeviceEvent) => void): () => void;
  /** Every line in both directions, including lines that are not JSON (boot loader text). */
  onLine(fn: (line: string, dir: LineDirection) => void): () => void;
}

const ACTION_TIMEOUT_MS = 15000;
const REQUEST_TIMEOUT_MS = 3000;
export const HEARTBEAT_MS = 500;

interface Pending {
  cmd: string;
  data: DeviceEvent[];
  resolve: (r: Reply) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}
interface EndWaiter {
  resolve: (ev: DeviceEvent) => void;
  reject: (e: Error) => void;
}

export interface BoardBaseOptions {
  /** Ping period while open (ms). 0 turns the heartbeat off (tests that drive time by hand). */
  heartbeatMs?: number;
}

/** The parts both boards share: ids, acks, waiting for ends, the heartbeat, listeners. */
export abstract class BoardBase implements Board {
  abstract readonly kind: BoardKind;
  readonly status: StoreApi<BoardStatus>;
  protected readonly heartbeatMs: number;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private ends = new Map<number, EndWaiter>();
  private eventFns = new Set<(ev: DeviceEvent) => void>();
  private lineFns = new Set<(line: string, dir: LineDirection) => void>();
  private beat: ReturnType<typeof setInterval> | null = null;
  private lastTxAt = 0;

  constructor(kind: BoardKind, opts: BoardBaseOptions = {}) {
    this.heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
    this.status = createStore<BoardStatus>(() => ({ kind, link: "closed", hello: null, error: null, reboots: 0 }));
  }

  /** Put one line (no newline) on the wire. */
  protected abstract writeRaw(line: string): Promise<void> | void;
  abstract open(): Promise<HelloEvent>;
  abstract close(): Promise<void>;

  protected setStatus(p: Partial<BoardStatus>) {
    this.status.setState(p);
  }

  onEvent(fn: (ev: DeviceEvent) => void) {
    this.eventFns.add(fn);
    return () => void this.eventFns.delete(fn);
  }
  onLine(fn: (line: string, dir: LineDirection) => void) {
    this.lineFns.add(fn);
    return () => void this.lineFns.delete(fn);
  }

  async sendLine(text: string) {
    this.lastTxAt = Date.now();
    for (const fn of this.lineFns) fn(text, "tx");
    await this.writeRaw(text);
  }

  private takeId() {
    const id = this.nextId;
    this.nextId = this.nextId >= 4294967295 ? 1 : this.nextId + 1;
    return id;
  }

  request(cmd: CommandName, args: Record<string, unknown> = {}, opts: SendOptions = {}): Promise<Reply> {
    return this.send(cmd, args, opts.timeoutMs ?? REQUEST_TIMEOUT_MS).reply;
  }

  async action(cmd: CommandName, args: Record<string, unknown> = {}, opts: SendOptions = {}): Promise<ActionResult> {
    const { reply, end } = this.send(cmd, args, REQUEST_TIMEOUT_MS, opts.timeoutMs ?? ACTION_TIMEOUT_MS);
    const r = await reply;
    return { reply: r, end: await end! };
  }

  async stop() {
    await this.request("stop", {}, { timeoutMs: 1500 });
  }

  /** Registers the waiters before the line goes out, so a reply that arrives at once is never missed. */
  private send(cmd: CommandName, args: Record<string, unknown>, ackTimeoutMs: number, endTimeoutMs?: number) {
    const link = this.status.getState().link;
    if (link !== "open" && link !== "opening") {
      const e = new BoardError("not_open", "Connect to a board first.", cmd);
      return { reply: Promise.reject(e), end: endTimeoutMs ? Promise.reject(e) : undefined };
    }
    const id = this.takeId();
    let end: Promise<DeviceEvent> | undefined;
    if (endTimeoutMs) {
      end = new Promise<DeviceEvent>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.ends.delete(id);
          reject(new BoardError("timeout", `"${cmd}" did not finish within ${endTimeoutMs / 1000} s.`, cmd, id));
        }, endTimeoutMs);
        this.ends.set(id, {
          resolve: (ev) => {
            clearTimeout(timer);
            resolve(ev);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
        });
      });
      end.catch(() => undefined); // the caller sees it through action(); avoid an unhandled rejection meanwhile
    }
    const reply = new Promise<Reply>((resolve, reject) => {
      const p: Pending = { cmd, data: [], resolve, reject, timer: null };
      p.timer = setTimeout(() => {
        this.pending.delete(id);
        this.failEnd(id, new BoardError("timeout", `No reply to "${cmd}" within ${ackTimeoutMs / 1000} s.`, cmd, id));
        reject(new BoardError("timeout", `No reply to "${cmd}" within ${ackTimeoutMs / 1000} s.`, cmd, id));
      }, ackTimeoutMs);
      this.pending.set(id, p);
    });
    reply.catch((e: unknown) => this.failEnd(id, e instanceof Error ? e : null));
    this.sendLine(JSON.stringify({ cmd, id, ...args })).catch((e: unknown) => {
      this.failPending(id, e instanceof BoardError ? e : new BoardError("write", e instanceof Error ? e.message : String(e), cmd, id));
    });
    return { reply, end };
  }

  private failEnd(id: number, e: Error | null) {
    const w = this.ends.get(id);
    if (!w) return;
    this.ends.delete(id);
    w.reject(e ?? new BoardError("refused", "The command was refused.", undefined, id));
  }

  private failPending(id: number, e: Error) {
    const p = this.pending.get(id);
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    this.pending.delete(id);
    p.reject(e);
  }

  /** Reject everything that is waiting (link closed, lost, or the board restarted). */
  protected failAll(e: BoardError) {
    for (const id of [...this.pending.keys()]) this.failPending(id, e);
    for (const id of [...this.ends.keys()]) this.failEnd(id, e);
  }

  /** Feed one received line (no newline). Lines that are not JSON objects are passed to onLine and otherwise ignored. */
  protected receiveLine(line: string) {
    for (const fn of this.lineFns) fn(line, "rx");
    const ev = parseDeviceLine(line);
    if (!ev) return;
    const id = typeof ev.id === "number" ? ev.id : null;

    if (ev.ev === "boot") {
      // The board restarted: whatever we were waiting for will never come.
      this.failAll(new BoardError("reset", `The board restarted (reset reason: ${String(ev.reset)}).`));
      if (this.status.getState().link === "open") this.setStatus({ reboots: this.status.getState().reboots + 1 });
    }

    if (id !== null) {
      const p = this.pending.get(id);
      if (p) {
        if (ev.ev === "ack") {
          if (p.timer) clearTimeout(p.timer);
          this.pending.delete(id);
          p.resolve({ id, ack: ev as AckEvent, data: p.data });
        } else if (ev.ev === "err") {
          this.failPending(id, new BoardError(String(ev.code), String(ev.msg ?? ev.code), p.cmd, id));
        } else {
          p.data.push(ev);
        }
      } else if ((COMPLETION_EVENTS as readonly string[]).includes(ev.ev)) {
        const w = this.ends.get(id);
        if (w) {
          this.ends.delete(id);
          w.resolve(ev);
        }
      }
    }
    for (const fn of this.eventFns) fn(ev);
  }

  /** Say hello (a few tries: opening the UART port can reset the board, which then prints boot loader text). */
  protected async handshake(tries = 3, perTryMs = 1500): Promise<HelloEvent> {
    let last: unknown = null;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await this.request("hello", {}, { timeoutMs: perTryMs });
        const hello = r.data.find((e) => e.ev === "hello") as HelloEvent | undefined;
        if (!hello) throw new BoardError("bad_hello", "The board acknowledged hello without saying who it is.", "hello");
        return hello;
      } catch (e) {
        last = e;
        if (e instanceof BoardError && e.code !== "timeout" && e.code !== "reset") throw e;
      }
    }
    throw last instanceof Error ? last : new BoardError("timeout", "The board did not answer hello.", "hello");
  }

  /** Ping while open so the firmware's 2 s heartbeat never trips while the page is connected. */
  protected startHeartbeat() {
    this.stopHeartbeat();
    if (this.heartbeatMs <= 0) return;
    this.beat = setInterval(() => {
      if (this.status.getState().link !== "open") return;
      if (Date.now() - this.lastTxAt < this.heartbeatMs) return; // something else went out recently
      this.request("ping", {}, { timeoutMs: 2000 }).catch(() => undefined);
    }, this.heartbeatMs);
  }
  protected stopHeartbeat() {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
  }
}

// ------------------------------------------------------------- typed helpers
/** The current io snapshot (`bench.read`). */
export async function readIo(board: Board): Promise<IoEvent> {
  const r = await board.request("bench.read");
  const io = r.data.find((e) => e.ev === "io");
  if (!io) throw new BoardError("bad_reply", "bench.read was acknowledged without an io event.", "bench.read", r.id);
  return io as unknown as IoEvent;
}

function cfgOf(r: Reply, cmd: string): CfgEvent {
  const c = r.data.find((e) => e.ev === "cfg");
  if (!c) throw new BoardError("bad_reply", `${cmd} was acknowledged without a cfg event.`, cmd, r.id);
  return c as unknown as CfgEvent;
}
export const getConfig = async (board: Board) => cfgOf(await board.request("cfg.get"), "cfg.get");
export const setConfig = async (board: Board, key: ConfigKey, value: boolean | number) =>
  cfgOf(await board.request("cfg.set", { key, value }), "cfg.set");
export const saveConfig = async (board: Board) => cfgOf(await board.request("cfg.save"), "cfg.save");
export const resetConfig = async (board: Board) => cfgOf(await board.request("cfg.reset"), "cfg.reset");
/** Set one flag and store it on the device at once (the "Apply fix" button). */
export async function applyFlag(board: Board, key: ConfigKey, value: boolean): Promise<DeviceConfig> {
  await setConfig(board, key, value);
  return (await saveConfig(board)).cfg;
}
export async function readPins(board: Board): Promise<PinsEvent> {
  const r = await board.request("bench.pins");
  const p = r.data.find((e) => e.ev === "pins");
  if (!p) throw new BoardError("bad_reply", "bench.pins was acknowledged without a pins event.", "bench.pins", r.id);
  return p as unknown as PinsEvent;
}
