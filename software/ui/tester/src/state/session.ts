// The connection: which board, its link state, the live io stream and the device config. Not persisted.
// Cards run their commands through `runOnCard`, which records the result line and marks the card as exercised.
import { create } from "zustand";
import {
  BoardError,
  SerialBoard,
  SimBoard,
  getConfig,
  webSerialSupported,
  type Board,
  type BoardKind,
  type ConfigStore,
  type DeviceConfig,
  type DeviceEvent,
  type HelloEvent,
  type IoEvent,
  type LinkState,
} from "../board";
import type { CardId } from "../cards/defs";
import { useFindings } from "./findings";

export type ResultTone = "busy" | "done" | "error" | "info";
export interface CardResult {
  tone: ResultTone;
  text: string;
  at: number;
}

interface Session {
  kind: BoardKind;
  board: Board | null;
  link: LinkState;
  hello: HelloEvent | null;
  error: { code: string; msg: string } | null;
  io: IoEvent | null;
  cfg: DeviceConfig | null;
  cfgSaved: boolean;
  /** Sensor outages the firmware reported (`error` events without an id), cleared by `recovered`. */
  partErrors: Partial<Record<string, string>>;
  /** The error codes of those outages (`hx711_not_ready`, `as5600_missing`, `i2c_bus`), for the Diagnose panels. */
  partCodes: Partial<Record<string, string>>;
  /** Debug mode wanted by the person (the board turns it off by itself on a heartbeat or a reboot; re-sent then). */
  debug: boolean;
  /** Turn debug mode on or off on the board. Resolves to an error text, or null when the board agreed. */
  setDebug: (on: boolean) => Promise<string | null>;
  /** The card whose command is running, if any. */
  running: CardId | null;
  results: Partial<Record<CardId, CardResult>>;
  /** Bumps on every Stop all, so a running sequence can see it was stopped. */
  stopCount: number;
  connect: (kind: BoardKind) => Promise<void>;
  disconnect: () => Promise<void>;
  stopAll: () => Promise<void>;
  setResult: (id: CardId, tone: ResultTone, text: string) => void;
  setCfg: (cfg: DeviceConfig, saved?: boolean) => void;
}

/** The simulated board keeps its device config in this browser, like the real one keeps it in flash. */
const simStore: ConfigStore = {
  load: () => {
    try {
      return localStorage.getItem("pm-tester-sim-device");
    } catch {
      return null;
    }
  },
  save: (t) => {
    try {
      localStorage.setItem("pm-tester-sim-device", t);
      return true;
    } catch {
      return false;
    }
  },
  clear: () => {
    try {
      localStorage.removeItem("pm-tester-sim-device");
      return true;
    } catch {
      return false;
    }
  },
};

let unsubs: (() => void)[] = [];

export const useSession = create<Session>((set, get) => {
  const armStream = async (board: Board) => {
    try {
      const c = await getConfig(board);
      set({ cfg: c.cfg, cfgSaved: c.saved });
      await board.request("bench.watch", { on: true, hz: 10 });
      if (get().debug) await board.request("bench.debug", { on: true });
    } catch {
      /* the next boot or reconnect arms it again */
    }
  };

  const onEvent = (board: Board) => (ev: DeviceEvent) => {
    if (get().board !== board) return;
    switch (ev.ev) {
      case "io":
        set({ io: ev as unknown as IoEvent });
        break;
      case "cfg": {
        const c = ev as unknown as { cfg: DeviceConfig; saved: boolean };
        set({ cfg: c.cfg, cfgSaved: c.saved });
        break;
      }
      case "boot":
        // The board restarted: the stream is off again. Re-arm once the link is up.
        if (get().link === "open") setTimeout(() => void armStream(board), 50);
        break;
      case "released":
        // The heartbeat also turns the stream off; re-arm if we are still here.
        if (ev.reason === "heartbeat" && get().link === "open") void armStream(board);
        break;
      case "error":
        if (ev.id === undefined || ev.id === null) {
          const part = String(ev.part ?? "board");
          set({ partErrors: { ...get().partErrors, [part]: String(ev.msg ?? ev.code) }, partCodes: { ...get().partCodes, [part]: String(ev.code) } });
        }
        break;
      case "recovered": {
        const p = { ...get().partErrors };
        const c = { ...get().partCodes };
        delete p[String(ev.part)];
        delete c[String(ev.part)];
        set({ partErrors: p, partCodes: c });
        break;
      }
    }
  };

  return {
    kind: "sim",
    board: null,
    link: "closed",
    hello: null,
    error: null,
    io: null,
    cfg: null,
    cfgSaved: true,
    partErrors: {},
    partCodes: {},
    debug: false,
    running: null,
    results: {},
    stopCount: 0,

    connect: async (kind) => {
      await get().disconnect();
      if (kind === "serial" && !webSerialSupported()) {
        set({ kind, error: { code: "no_web_serial", msg: "USB needs Chrome or Edge on a desktop computer. The simulated board works anywhere." } });
        return;
      }
      const board: Board = kind === "sim" ? new SimBoard({ store: simStore }) : new SerialBoard();
      unsubs = [
        board.status.subscribe((st) => {
          if (get().board !== board) return;
          set({ link: st.link, hello: st.hello, error: st.error });
          if (st.link === "lost") set({ io: null, running: null });
        }),
        board.onEvent(onEvent(board)),
      ];
      set({ kind, board, link: "opening", error: null, hello: null, io: null, cfg: null, partErrors: {}, partCodes: {}, running: null, results: {} });
      try {
        await board.open();
        await armStream(board);
      } catch (e) {
        if (get().board !== board) return;
        const err = e instanceof BoardError ? e : new BoardError("open_failed", String(e));
        set({ link: "closed", error: { code: err.code, msg: err.message } });
      }
    },

    disconnect: async () => {
      const b = get().board;
      for (const u of unsubs) u();
      unsubs = [];
      set({ board: null, link: "closed", io: null, running: null });
      if (b) await b.close().catch(() => undefined);
    },

    stopAll: async () => {
      set({ stopCount: get().stopCount + 1 });
      const b = get().board;
      if (!b || get().link !== "open") return;
      try {
        await b.stop();
      } catch {
        /* a lost link already stops the board through its heartbeat */
      }
    },

    setDebug: async (on) => {
      set({ debug: on });
      const b = get().board;
      if (!b || get().link !== "open") return null;
      try {
        await b.request("bench.debug", { on });
        return null;
      } catch (e) {
        return explain(e);
      }
    },

    setResult: (id, tone, text) => set({ results: { ...get().results, [id]: { tone, text, at: Date.now() } } }),
    setCfg: (cfg, saved = false) => set({ cfg, cfgSaved: saved }),
  };
});

/** Plain words for a refused command or a link problem. */
export function explain(e: unknown): string {
  if (!(e instanceof BoardError)) return e instanceof Error ? e.message : String(e);
  switch (e.code) {
    case "busy":
      return "Refused: something else is still running. Wait for it, or press Stop all.";
    case "home_pressed":
      return "Refused: the advance home switch reads pressed, so the carriage will not move further toward it.";
    case "wind_limit":
      return "Refused: the shaft would pass ±370° of net rotation (the cable would wind up). Turn back the other way.";
    case "servo_limit":
      return "The tip is already at that limit.";
    case "not_attached":
      return "Attach the servo first.";
    case "not_ready":
      return "The load cell has no reading yet. Try again in a moment; if it stays, see No response.";
    case "out_of_range":
      return `Refused: ${e.message}`;
    case "store":
      return "The board could not store the setting in its flash memory.";
    case "debug_off":
      return "Debug mode is off on the board. Turn it on again.";
    case "bad_pin":
      return `Refused: ${e.message}`;
    case "not_open":
      return "Connect to a board first.";
    case "timeout":
      return `No answer from the board in time (${e.message})`;
    case "reset":
      return "The board restarted during the command. It boots with everything off.";
    case "closed":
      return "The connection was closed.";
    default:
      return `${e.message} (${e.code})`;
  }
}

/**
 * Run a command for a card: the card shows "running", then the result line. Every run counts as testing the
 * card again after a fix. Returns the result, or null when it failed (the error is already shown).
 */
export async function runOnCard<T>(id: CardId, busyText: string, fn: (board: Board) => Promise<T>, doneText?: (r: T) => string): Promise<T | null> {
  const s = useSession.getState();
  const board = s.board;
  if (!board || s.link !== "open") {
    s.setResult(id, "error", "Connect to a board first.");
    return null;
  }
  useSession.setState({ running: id });
  s.setResult(id, "busy", busyText);
  useFindings.getState().markTested(id);
  try {
    const r = await fn(board);
    // A move that was stopped, or ended in a board error, must not show the "done" tick
    const end = (r as { end?: DeviceEvent } | null)?.end;
    const tone: ResultTone = end?.ev === "error" ? "error" : end?.ev === "stopped" ? "info" : "done";
    if (doneText) useSession.getState().setResult(id, tone, doneText(r));
    return r;
  } catch (e) {
    useSession.getState().setResult(id, "error", explain(e));
    return null;
  } finally {
    if (useSession.getState().running === id) useSession.setState({ running: null });
  }
}
