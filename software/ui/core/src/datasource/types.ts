// The UI's only door to hardware. Screens never import a concrete source.
import type { StoreApi } from "zustand/vanilla";
import type { Axis, DeviceStatus, Limits, PressRaw, Sample } from "../types";

export type Unsubscribe = () => void;

/** Minimal observable: subscribe returns an unsubscribe function. */
export type Observable<T> = { subscribe(fn: (v: T) => void): Unsubscribe; get?(): T };

export interface DataSource {
  readonly kind: "simulator" | "device";
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  /** Device status as a zustand vanilla store (subscribe / getState). */
  readonly statusStore: StoreApi<DeviceStatus>;
  status(): Observable<DeviceStatus>;
  home(axes?: Axis[]): Promise<void>;
  jog(axis: Axis, delta: number): Promise<void>;
  moveTo(x: number, theta: number): Promise<void>;
  tare(): Promise<void>;
  /** Press until maxDepth past contact or maxForce; streams samples() while running. */
  press(limits: Limits): Promise<PressRaw>;
  samples(): Observable<Sample>;
  /** Immediate stop; also disables the drivers (position is lost: rehome after). */
  stop(): Promise<void>;
  /** Playback speed multiplier (simulator only; device ignores it). */
  speed: number;
}

export const INITIAL_STATUS: DeviceStatus = {
  link: "disconnected",
  state: "idle",
  homed: { adv: false, rot: false, press: false },
  x: 0,
  theta: 0,
  depth: 0,
  force: 0,
};

/** Tiny typed emitter for sample streams (status uses a zustand store). */
export function createEmitter<T>() {
  const subs = new Set<(v: T) => void>();
  return {
    emit(v: T) {
      for (const s of subs) s(v);
    },
    observable(): Observable<T> {
      return {
        subscribe(fn) {
          subs.add(fn);
          return () => subs.delete(fn);
        },
      };
    },
  };
}

export class AbortedError extends Error {
  constructor(msg = "Stopped") {
    super(msg);
    this.name = "AbortedError";
  }
}

export class DeviceError extends Error {
  code: string;
  constructor(code: string, msg: string) {
    super(msg);
    this.name = "DeviceError";
    this.code = code;
  }
}
