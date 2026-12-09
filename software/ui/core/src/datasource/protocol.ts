// DRAFT serial protocol (docs/data-model.md). Newline-delimited JSON at 115200 baud.
// The firmware will finalise it; only this file and webserial.ts should change when it does.
import type { Axis } from "../types";

export const BAUD = 115200;

export type HostCmd =
  | { cmd: "hello" }
  | { cmd: "home"; axes: Axis[] }
  | { cmd: "jog"; axis: Axis; d: number }
  | { cmd: "move"; x: number; th: number }
  | { cmd: "tare" }
  | { cmd: "press"; maxDepth: number; maxForce: number }
  | { cmd: "stop" };

export type DeviceEvent =
  | { ev: "hello"; fw: string }
  | {
      ev: "status";
      x: number;
      th: number;
      d: number;
      f: number;
      homed: Partial<Record<Axis, boolean>>;
      state: "idle" | "moving" | "pressing" | "homing" | "error";
    }
  | { ev: "s"; t: number; d: number; f: number }
  | { ev: "press_done"; contact: number; maxD: number; peakF: number; limit: "depth" | "force" }
  | { ev: "error"; code: string; msg: string };

export const encode = (c: HostCmd) => JSON.stringify(c) + "\n";

/** Parse one line; returns null for blank or malformed lines (logged by the caller). */
export function parseLine(line: string): DeviceEvent | null {
  const s = line.trim();
  if (!s) return null;
  try {
    const o = JSON.parse(s);
    if (o && typeof o.ev === "string") return o as DeviceEvent;
  } catch {
    /* fall through */
  }
  return null;
}

/** Splits a text stream into lines (handles chunks that cut lines in half). */
export class LineSplitter implements Transformer<string, string> {
  private buf = "";
  transform(chunk: string, ctl: TransformStreamDefaultController<string>) {
    this.buf += chunk;
    const parts = this.buf.split(/\r?\n/);
    this.buf = parts.pop() ?? "";
    for (const p of parts) ctl.enqueue(p);
  }
  flush(ctl: TransformStreamDefaultController<string>) {
    if (this.buf) ctl.enqueue(this.buf);
  }
}
