// WebSerialSource: talks to the ESP32-S3 over native navigator.serial (Chrome only).
import { createStore } from "zustand/vanilla";
import type { Axis, DeviceStatus, Limits, PressRaw, Sample } from "../types";
import { BAUD, LineSplitter, encode, parseLine, type DeviceEvent, type HostCmd } from "./protocol";
import { AbortedError, DeviceError, INITIAL_STATUS, createEmitter, type DataSource } from "./types";

export const webSerialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;

type Waiter = { pred: (e: DeviceEvent) => boolean; resolve: (e: DeviceEvent) => void; reject: (e: Error) => void; timer: number };

export class WebSerialSource implements DataSource {
  readonly kind = "device" as const;
  readonly statusStore = createStore<DeviceStatus>(() => ({ ...INITIAL_STATUS }));
  speed = 1;
  private port: SerialPort | null = null;
  private writer: WritableStreamDefaultWriter<string> | null = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  private sampleEmitter = createEmitter<Sample>();
  private waiters = new Set<Waiter>();
  private pressSamples: Sample[] = [];
  /** Lines that failed to parse, kept for the debug console. */
  readonly rejectedLines: string[] = [];

  status() {
    const store = this.statusStore;
    return { subscribe: (fn: (s: DeviceStatus) => void) => store.subscribe(fn), get: () => store.getState() };
  }
  samples() {
    return this.sampleEmitter.observable();
  }
  private set(p: Partial<DeviceStatus>) {
    this.statusStore.setState(p);
  }

  /** Must be called from a user gesture (Chrome shows the port picker). */
  async connect() {
    if (!webSerialSupported()) throw new DeviceError("NO_WEB_SERIAL", "Web Serial needs Chrome or Edge on desktop.");
    this.set({ ...INITIAL_STATUS, link: "connecting" });
    try {
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: BAUD });
      const info = this.port.getInfo();
      this.set({ port: info.usbVendorId ? `USB ${info.usbVendorId.toString(16)}:${info.usbProductId?.toString(16)}` : "Serial port" });
      const enc = new TextEncoderStream();
      enc.readable.pipeTo(this.port.writable!);
      this.writer = enc.writable.getWriter();
      const lines = this.port.readable!.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).pipeThrough(new TransformStream(new LineSplitter()));
      this.reader = lines.getReader();
      void this.readLoop();
      navigator.serial.addEventListener("disconnect", this.onDisconnect);
      const hello = await this.request({ cmd: "hello" }, (e) => e.ev === "hello", 3000);
      if (hello.ev === "hello") this.set({ firmware: hello.fw });
      this.set({ link: "connected", state: "idle" });
    } catch (e) {
      const err = e instanceof DeviceError ? e : new DeviceError("CONNECT_FAILED", e instanceof Error ? e.message : String(e));
      this.set({ link: "error", error: { code: err.code, msg: err.message } });
      throw err;
    }
  }

  private onDisconnect = () => {
    this.failAll(new DeviceError("PORT_LOST", "USB link lost. Check the cable, then reconnect."));
    this.set({ link: "error", state: "error", error: { code: "PORT_LOST", msg: "USB link lost. Check the cable, then reconnect." } });
  };

  private async readLoop() {
    try {
      for (;;) {
        const { value, done } = await this.reader!.read();
        if (done) break;
        const ev = parseLine(value);
        if (!ev) {
          if (value.trim()) this.rejectedLines.push(value);
          continue;
        }
        this.handle(ev);
      }
    } catch {
      this.onDisconnect();
    }
  }

  private handle(ev: DeviceEvent) {
    switch (ev.ev) {
      case "status":
        this.set({
          x: ev.x,
          theta: ev.th,
          depth: ev.d,
          force: ev.f,
          state: ev.state,
          homed: { ...this.statusStore.getState().homed, ...ev.homed },
        });
        break;
      case "s": {
        const smp = { t: ev.t, d: ev.d, f: ev.f };
        this.pressSamples.push(smp);
        this.sampleEmitter.emit(smp);
        break;
      }
      case "error":
        this.set({ state: "error", error: { code: ev.code, msg: ev.msg } });
        this.failAll(new DeviceError(ev.code, ev.msg));
        break;
    }
    for (const w of [...this.waiters])
      if (w.pred(ev)) {
        clearTimeout(w.timer);
        this.waiters.delete(w);
        w.resolve(ev);
      }
  }

  private failAll(err: Error) {
    for (const w of this.waiters) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    this.waiters.clear();
  }

  private async request(cmd: HostCmd, until: (e: DeviceEvent) => boolean, timeoutMs = 30000): Promise<DeviceEvent> {
    if (!this.writer) throw new DeviceError("NOT_CONNECTED", "Connect before sending commands.");
    const p = new Promise<DeviceEvent>((resolve, reject) => {
      const w: Waiter = {
        pred: until,
        resolve,
        reject,
        timer: window.setTimeout(() => {
          this.waiters.delete(w);
          reject(new DeviceError("TIMEOUT", `No reply to "${cmd.cmd}" within ${timeoutMs / 1000} s.`));
        }, timeoutMs),
      };
      this.waiters.add(w);
    });
    await this.writer.write(encode(cmd));
    return p;
  }

  private idle = (e: DeviceEvent) => e.ev === "status" && e.state === "idle";

  async disconnect() {
    this.failAll(new AbortedError("Disconnected"));
    navigator.serial?.removeEventListener("disconnect", this.onDisconnect);
    try {
      await this.reader?.cancel();
      await this.writer?.close();
      await this.port?.close();
    } catch {
      /* port may already be gone */
    }
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.set({ ...INITIAL_STATUS });
  }

  async home(axes: Axis[] = ["adv", "rot", "press"]) {
    await this.request({ cmd: "home", axes }, this.idle, 60000);
  }
  async jog(axis: Axis, delta: number) {
    await this.request({ cmd: "jog", axis, d: delta }, this.idle);
  }
  async moveTo(x: number, theta: number) {
    await this.request({ cmd: "move", x, th: theta }, this.idle);
  }
  async tare() {
    await this.request({ cmd: "tare" }, this.idle);
  }
  async press(limits: Limits): Promise<PressRaw> {
    this.pressSamples = [];
    const done = await this.request({ cmd: "press", maxDepth: limits.maxDepth, maxForce: limits.maxForce }, (e) => e.ev === "press_done");
    if (done.ev !== "press_done") throw new DeviceError("PROTOCOL", "Unexpected reply to press.");
    return { samples: this.pressSamples, contactDepth: done.contact, maxDepth: done.maxD, peakForce: done.peakF, hitLimit: done.limit };
  }
  async stop() {
    this.failAll(new AbortedError());
    if (this.writer) await this.writer.write(encode({ cmd: "stop" }));
    this.set({ homed: { adv: false, rot: false, press: false } });
  }
}
