// BleSource against a fake board that answers like ble_full.ino (12/7): a whole test ring through the
// ScanController, with the command order the bench needs (rotate, tare, push+retract) and the unwind.
import { afterEach, describe, expect, it } from "vitest";
import { BleSource, MM_PER_COUNT } from "../src/datasource/ble";
import { ScanController } from "../src/scan";
import { DEFAULT_RING, ringGrid, ringLimits, ringRegion } from "../src/ring";

class FakeChar extends EventTarget {
  value?: DataView;
  constructor(private onWrite?: (s: string) => void) {
    super();
  }
  async startNotifications() {
    return this;
  }
  async writeValueWithoutResponse(d: BufferSource) {
    this.onWrite?.(new TextDecoder().decode(d as Uint8Array).trim());
  }
  async writeValue(d: BufferSource) {
    return this.writeValueWithoutResponse(d);
  }
}

class FakeBoard {
  adv = 0;
  rot = 0;
  tip = 0;
  dir = 0;
  homedA = false;
  homedR = false;
  cmds: string[] = [];
  tx = new FakeChar();
  rx = new FakeChar((s) => this.onCmd(s));
  timer: ReturnType<typeof setInterval>;
  count = 0;
  constructor() {
    this.timer = setInterval(() => this.status(), 5);
  }
  emit(line: string) {
    // split like the firmware does at a 20-byte MTU, to exercise the line re-joining
    const bytes = new TextEncoder().encode(line + "\n");
    for (let i = 0; i < bytes.length; i += 20) {
      this.tx.value = new DataView(bytes.slice(i, i + 20).buffer);
      this.tx.dispatchEvent(new Event("characteristicvaluechanged"));
    }
  }
  status() {
    const f = (this.homedA ? "A" : "") + (this.homedR ? "R" : "") || "-";
    this.emit(`S,${this.count++},0,${Math.round(this.rot * 10)},${Math.round(this.adv * 100)},E${f},100,o,12,1500,${this.tip},${this.dir},40,30,100`);
  }
  later(fn: () => void) {
    setTimeout(fn, 1);
  }
  onCmd(c: string) {
    if (c.startsWith("p,")) return;
    this.cmds.push(c);
    const [op, a, b] = c.split(" ");
    const sgn = (v: number, d: number) => (v >= 0 ? "+" : "") + v.toFixed(d);
    this.later(() => {
      if (op === "e") this.emit("drivers on");
      else if (op === "h") {
        this.adv = 1;
        this.rot = 0;
        this.homedA = this.homedR = true;
        this.emit("homing advance");
        this.emit("advance homed, at +1.00 mm");
        this.emit("homing rotation");
        this.emit("rotation homed, at 0 deg");
      } else if (op === "a") {
        const t = this.adv + +a;
        if (t < 0 || t > 150) return this.emit(`err would leave 0..150 mm (at ${sgn(this.adv, 2)})`);
        this.adv = t;
        this.emit(`advance at ${sgn(this.adv, 2)} mm`);
      } else if (op === "r") {
        let d = +a;
        if (Math.abs(d) > 90) (d = Math.sign(d) * 90), this.emit("capped to 90 deg");
        if (Math.abs(this.rot + d) > 370) return this.emit("err past the 370 deg cable limit");
        this.rot += d;
        this.emit(`rotation at ${sgn(this.rot, 1)} deg`);
      } else if (op === "t") this.emit("load tared");
      else if (op === "va") this.emit(`advance speed ${(+a).toFixed(1)} mm/s`);
      else if (op === "vr") this.emit(`rotation speed ${(+a).toFixed(1)} deg/s`);
      else if (op === "v") this.emit(`servo offset ${a} us`);
      else if (op === "k") {
        const F = +a;
        // 100 counts of free travel, then 150 counts per mm of ... load rises 60 counts per encoder count
        let travel = 0, load = 0, contact = -1, why = "m";
        for (let i = 0; i < 400; i++) {
          travel += 5;
          if (this.dir === 0 && travel >= 40) this.dir = 1;
          load = travel > 100 ? (travel - 100) * 60 : 0;
          if (contact < 0 && load >= 1500) contact = travel;
          this.emit(`P,${i * 12},${travel},${-load}`);
          if (load >= F) { why = "f"; break; }
          if (contact >= 0 && travel - contact >= +b) { why = "d"; break; }
        }
        this.emit(`K,${travel},${contact},${load},${why},${this.tip}`);
      } else if (op === "s") this.emit("idle");
      else this.emit("err unknown: " + c);
    });
  }
  stopTimer() {
    clearInterval(this.timer);
  }
}

let board: FakeBoard | null = null;
afterEach(() => board?.stopTimer());

function install() {
  board = new FakeBoard();
  const b = board;
  const device = Object.assign(new EventTarget(), {
    name: "PalpMapper",
    gatt: {
      connected: true,
      connect: async () => device.gatt,
      disconnect() {},
      getPrimaryService: async () => ({ getCharacteristic: async (u: string) => (u.startsWith("6e400003") ? b.tx : b.rx) }),
    },
  });
  Object.defineProperty(globalThis.navigator, "bluetooth", { value: { requestDevice: async () => device }, configurable: true });
  return b;
}

describe("BleSource", () => {
  it("runs a two-ring test: rotate, tare, press at every point, advance once and unwind between rings", async () => {
    const b = install();
    const src = new BleSource();
    await src.connect();
    expect(src.statusStore.getState().link).toBe("connected");
    await src.home();
    expect(src.statusStore.getState().homed).toEqual({ adv: true, rot: true, press: true });

    const ring = { ...DEFAULT_RING, x: 20, rings: 2, step: 10, dth: 90 };
    await src.setSpeeds({ adv: ring.advSpeed, rot: ring.rotSpeed, servo: ring.servoUs });
    const ctl = new ScanController(src);
    b.cmds.length = 0;
    await ctl.start({ mode: "raster", region: ringRegion(ring), grid: ringGrid(ring), limits: ringLimits(ring), thresholds: { stiffer: 1.5, softer: 0.7 } });

    const st = ctl.state;
    expect(st.phase).toBe("complete");
    expect(st.presses.map((p) => [p.x, p.theta])).toEqual([
      [20, 0], [20, 90], [20, 180], [20, 270],
      [30, 0], [30, 90], [30, 180], [30, 270],
    ]);
    // every press is preceded by a tare
    const ks = b.cmds.map((c, i) => [c, b.cmds[i - 1]] as const).filter(([c]) => c.startsWith("k "));
    expect(ks).toHaveLength(8);
    for (const [, prev] of ks) expect(prev).toBe("t");
    // the force limit goes to the board in counts; depth past contact in encoder counts
    expect(b.cmds.find((c) => c.startsWith("k "))).toBe(`k ${ring.forceCounts} ${Math.round(ring.depthMm / MM_PER_COUNT)}`);
    // one advance of 19 mm to the first ring, one of 10 mm to the next, and an unwind of 270° in 90° chunks
    expect(b.cmds.filter((c) => c.startsWith("a ") && !c.startsWith("a  "))).toEqual(["a 19.00", "a 10.00"]);
    const i2 = b.cmds.indexOf("a 10.00");
    expect(b.cmds.slice(i2 + 1, i2 + 4)).toEqual(["r -90.0", "r -90.0", "r -90.0"]);
    expect(b.rot).toBe(270);
    // every press has a finite stiffness from the streamed samples
    for (const p of st.presses) expect(Number.isFinite(p.stiffness) && p.stiffness > 0).toBe(true);
    await src.disconnect();
  }, 20000);

  it("stop rejects the move in flight and sends s straight away", async () => {
    const b = install();
    const src = new BleSource();
    await src.connect();
    await src.home();
    const p = src.moveTo(100, 0);
    await src.stop();
    await expect(p).rejects.toThrow();
    expect(b.cmds.at(-1)).toBe("s");
  });

  it("board errors reject with the board's words", async () => {
    install();
    const src = new BleSource();
    await src.connect();
    await src.home();
    await expect(src.moveTo(200, 0)).rejects.toThrow(/0\.\.150/);
  });
});
