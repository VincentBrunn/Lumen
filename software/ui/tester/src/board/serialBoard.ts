// SerialBoard: the real ESP32-S3 over native Web Serial (Chrome or Edge on desktop; not Safari or Firefox).
// NOT PROVEN ON HARDWARE: written with no board on USB. The framing and handshake are tested against SimFirmware
// through a fake port (test/serialBoard.test.ts).
//
// Either USB-C socket on the DevKitC-1 works (the firmware answers on both). On the UART socket, opening the port
// can reset the board, which then prints boot loader text: every line that is not a JSON object is ignored.
import { BoardBase, BoardError, type BoardBaseOptions } from "./board";
import { BAUD, type HelloEvent } from "./protocol";

export const webSerialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;

/** The parts of a Web Serial port this class uses (lets tests pass a fake). */
export interface PortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

export interface SerialBoardOptions extends BoardBaseOptions {
  /** Use this port instead of asking Chrome for one (tests, or a port the page already has permission for). */
  port?: PortLike;
}

/** Longest received line kept; longer garbage is dropped so a babbling port cannot fill memory. */
const MAX_RX_LINE = 8192;

/** USB ids of the two DevKitC-1 sockets, offered first in Chrome's picker. */
export const DEVKIT_FILTERS = [
  { usbVendorId: 0x10c4, usbProductId: 0xea60 }, // CP2102N bridge ("UART" socket)
  { usbVendorId: 0x303a }, // Espressif USB-Serial/JTAG ("USB" socket)
];

export class SerialBoard extends BoardBase {
  readonly kind = "serial" as const;
  private port: PortLike | null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private readonly enc = new TextEncoder();
  private closing = false;
  /** Description of the port for the top bar, e.g. "USB 10c4:ea60". */
  portLabel = "";

  constructor(opts: SerialBoardOptions = {}) {
    super("serial", opts);
    this.port = opts.port ?? null;
  }

  async open(): Promise<HelloEvent> {
    this.setStatus({ link: "opening", error: null, hello: null });
    this.closing = false;
    try {
      if (!this.port) {
        if (!webSerialSupported()) throw new BoardError("no_web_serial", "Web Serial needs Chrome or Edge on a desktop computer.");
        // Any serial port may be chosen; the DevKit's two USB ids are not enforced, only explained in the guide.
        this.port = (await navigator.serial.requestPort()) as unknown as PortLike;
      }
      await this.port.open({ baudRate: BAUD });
      const info = this.port.getInfo?.() ?? {};
      this.portLabel = info.usbVendorId
        ? `USB ${info.usbVendorId.toString(16).padStart(4, "0")}:${(info.usbProductId ?? 0).toString(16).padStart(4, "0")}`
        : "Serial port";
      if (!this.port.writable || !this.port.readable) throw new BoardError("port", "The serial port opened without streams.");
      this.writer = this.port.writable.getWriter();
      this.reader = this.port.readable.getReader();
      void this.readLoop(this.reader);
      if (webSerialSupported()) navigator.serial.addEventListener("disconnect", this.onDisconnect);
      const hello = await this.handshake(3, 1500);
      this.setStatus({ link: "open", hello });
      this.startHeartbeat();
      return hello;
    } catch (e) {
      const err = e instanceof BoardError ? e : new BoardError("open_failed", e instanceof Error ? e.message : String(e));
      await this.teardown();
      this.setStatus({ link: "closed", error: { code: err.code, msg: err.message } });
      throw err;
    }
  }

  async close() {
    this.closing = true;
    this.stopHeartbeat();
    this.failAll(new BoardError("closed", "The connection was closed."));
    await this.teardown();
    this.setStatus({ link: "closed" });
  }

  private async teardown() {
    if (webSerialSupported()) navigator.serial.removeEventListener("disconnect", this.onDisconnect);
    try {
      await this.reader?.cancel();
    } catch {
      /* already gone */
    }
    try {
      this.reader?.releaseLock();
      this.writer?.releaseLock();
    } catch {
      /* already released */
    }
    this.reader = null;
    this.writer = null;
    try {
      await this.port?.close();
    } catch {
      /* already closed or unplugged */
    }
  }

  private onDisconnect = (e: Event) => {
    const target: unknown = e.target;
    if (target && this.port && target !== (this.port as unknown)) return;
    this.lost("unplugged", "The USB cable was unplugged.");
  };

  private lost(code: string, msg: string) {
    if (this.closing || this.status.getState().link === "closed") return;
    this.stopHeartbeat();
    this.failAll(new BoardError(code, msg));
    this.setStatus({ link: "lost", error: { code, msg } });
  }

  protected async writeRaw(line: string) {
    if (!this.writer) throw new BoardError("not_open", "The serial port is not open.");
    await this.writer.write(this.enc.encode(line + "\n"));
  }

  private async readLoop(reader: ReadableStreamDefaultReader<Uint8Array>) {
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).replace(/\r$/, "");
          buf = buf.slice(nl + 1);
          if (line.trim()) this.receiveLine(line);
        }
        if (buf.length > MAX_RX_LINE) buf = "";
      }
      this.lost("port_closed", "The serial port closed.");
    } catch (e) {
      this.lost("read_failed", e instanceof Error ? e.message : String(e));
    }
  }
}
