// SerialBoard over a fake Web Serial port. The far end of the fake port is the firmware model itself, so these tests
// check the byte-level side: framing, chunked reads, boot loader text, the hello handshake, and a lost link.
// The real Web Serial API and the real board were NOT available (no board on USB); see the ledger.
import { afterEach, describe, expect, it } from "vitest";
import { BoardError } from "../src/board/board";
import { SerialBoard, type PortLike } from "../src/board/serialBoard";
import { MemoryStore, SimFirmware } from "../src/sim/firmware";
import { SimHardware } from "../src/sim/hardware";

/** A pretend USB serial port with the firmware model behind it, ticking in (sped-up) real time. */
class FakePort implements PortLike {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  opened = false;
  baud = 0;
  hw = new SimHardware();
  fw: SimFirmware | null = null;
  private ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private enc = new TextEncoder();
  private dec = new TextDecoder();
  /** Received host bytes, for assertions. */
  hostText = "";
  /** Split device output into chunks of this many bytes (a USB read rarely ends on a newline). */
  chunk = 7;
  /** Drop every host line: a board that never answers. */
  deaf = false;

  constructor(private bootNoise: string[] = []) {}

  async open(o: { baudRate: number }) {
    this.baud = o.baudRate;
    this.opened = true;
    this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.ctrl = c) });
    this.writable = new WritableStream<Uint8Array>({
      write: (bytes) => {
        const text = this.dec.decode(bytes, { stream: true });
        this.hostText += text;
        if (!this.deaf) this.fw?.feed(text);
      },
    });
    // Opening the UART socket resets the board: ROM text first, then the firmware boots.
    for (const l of this.bootNoise) this.deviceWrite(l);
    this.fw = new SimFirmware({ raw: this.hw, store: new MemoryStore(), sink: (l) => this.deviceWrite(l) });
    this.hw.resetElectronics("poweron");
    this.fw.boot();
    this.timer = setInterval(() => {
      for (let i = 0; i < 20; i++) {
        this.hw.advance(1);
        this.fw?.tick();
      }
    }, 5);
  }
  async close() {
    if (this.timer) clearInterval(this.timer);
    this.opened = false;
  }
  getInfo() {
    return { usbVendorId: 0x10c4, usbProductId: 0xea60 };
  }
  private deviceWrite(line: string) {
    const bytes = this.enc.encode(line + "\r\n");
    for (let i = 0; i < bytes.length; i += this.chunk) this.ctrl?.enqueue(bytes.slice(i, i + this.chunk));
  }
  /** The cable is pulled. */
  unplug() {
    if (this.timer) clearInterval(this.timer);
    this.ctrl?.error(new Error("The device has been lost."));
  }
}

let open: SerialBoard[] = [];
afterEach(async () => {
  for (const b of open) await b.close();
  open = [];
});

async function connect(port: FakePort) {
  const board = new SerialBoard({ port, heartbeatMs: 200 });
  open.push(board);
  const hello = await board.open();
  return { board, hello };
}

describe("SerialBoard (fake port, firmware model behind it)", () => {
  it("opens at 115200, ignores boot loader text and says hello", async () => {
    const port = new FakePort(["ESP-ROM:esp32s3-20210327", "rst:0x1 (POWERON),boot:0x8 (SPI_FAST_FLASH_BOOT)", "{not json either", ""]);
    const rx: string[] = [];
    const { board, hello } = await connect(port);
    board.onLine((l, d) => d === "rx" && rx.push(l));
    expect(port.baud).toBe(115200);
    expect(hello).toMatchObject({ ev: "hello", fw: "0.1.0", proto: 1, mode: "bench" });
    expect(board.status.getState()).toMatchObject({ link: "open", kind: "serial" });
    expect(board.portLabel).toBe("USB 10c4:ea60");
    expect(port.hostText).toMatch(/^\{"cmd":"hello","id":1\}\n/);
  });

  it("runs a move end to end over chunked bytes", async () => {
    const port = new FakePort();
    const { board } = await connect(port);
    const r = await board.action("bench.adv", { dir: "toward", mm: 0.5, speed: 5 });
    expect(r.end).toMatchObject({ ev: "done", what: "adv", moved: 0.5 });
  });

  it("keeps the firmware heartbeat fed while idle and connected", async () => {
    const port = new FakePort();
    const { board } = await connect(port);
    const events: string[] = [];
    board.onEvent((e) => events.push(e.ev));
    await board.request("bench.enable", { on: true });
    await new Promise((r) => setTimeout(r, 400)); // about 1.6 s of board time at the fake port's 4x speed
    expect(port.hostText).toContain('"cmd":"ping"');
    expect(events).not.toContain("released");
  });

  it("a refused command rejects with the firmware's error code", async () => {
    const { board } = await connect(new FakePort());
    await expect(board.request("bench.rot", { dir: "cw", deg: 5 })).rejects.toMatchObject({ code: "bad_arg", cmd: "bench.rot" });
  });

  it("gives up on a board that never answers", async () => {
    const port = new FakePort();
    port.deaf = true;
    const board = new SerialBoard({ port, heartbeatMs: 0 });
    const t0 = Date.now();
    const e = await board.open().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BoardError);
    expect(e).toMatchObject({ code: "timeout" });
    // Three hello tries. The first is cut short by the board's own "boot" line (opening the port reset it), which
    // is what lets a real reset-on-open board answer the second try at once; the other two wait 1.5 s each.
    expect(Date.now() - t0).toBeGreaterThanOrEqual(2900);
    expect(board.status.getState()).toMatchObject({ link: "closed", error: { code: "timeout" } });
    expect(port.opened).toBe(false);
  }, 10000);

  it("an unplugged cable marks the link lost and rejects what was waiting", async () => {
    const port = new FakePort();
    const { board } = await connect(port);
    const p = board.action("bench.adv", { dir: "toward", mm: 10, speed: 1 }).catch((x: unknown) => x);
    await new Promise((r) => setTimeout(r, 30));
    port.unplug();
    const e = await p;
    expect(e).toBeInstanceOf(BoardError);
    expect(board.status.getState().link).toBe("lost");
    expect(board.status.getState().error?.code).toBe("read_failed");
  });
});
