// The live readings saved with a verdict, per card (they go into the export next to the verdict).
import type { DeviceConfig, HelloEvent, IoEvent } from "../board";
import type { Reading } from "../state/findings";
import type { CardId } from "./defs";

type Ctx = { io: IoEvent | null; hello: HelloEvent | null; cfg: DeviceConfig | null };
const r1 = (v: number) => Math.round(v * 10) / 10;

export function snapshot(id: CardId, { io, hello, cfg }: Ctx): Record<string, Reading> {
  if (!io) return hello ? { fw: hello.fw } : {};
  switch (id) {
    case "board":
      return { fw: hello?.fw ?? null, proto: hello?.proto ?? null, resetReason: hello?.reset ?? null, uptimeMs: io.t };
    case "enable":
      return { energised: io.en, invertEnable: cfg?.invert.enable ?? null };
    case "adv":
      return { netMm: r1(io.adv.mm), homePressed: io.advHome.on, invertAdvDir: cfg?.invert.advDir ?? null };
    case "rot":
      return { netDeg: r1(io.rot.deg), invertRotDir: cfg?.invert.rotDir ?? null };
    case "servo":
      return { attached: io.servo.on, pulseUs: io.servo.us, atLimit: io.servo.at || null, minUs: cfg?.servo.minUs ?? null, maxUs: cfg?.servo.maxUs ?? null, invertServo: cfg?.invert.servo ?? null };
    case "advHome":
      return { pressed: io.advHome.on, pinLevel: io.advHome.raw, presses: io.advHome.n, invertAdvHome: cfg?.invert.advHome ?? null };
    case "rotHome":
      return { inSlot: io.rotHome.on, pinLevel: io.rotHome.raw, passes: io.rotHome.n, invertRotHome: cfg?.invert.rotHome ?? null };
    case "force":
      return { ok: io.force.ok, raw: io.force.raw, value: io.force.val, noisePP: io.force.noise, sps: io.force.sps, railed: io.force.rail, invertForce: cfg?.invert.force ?? null };
    case "depth":
      return { found: io.depth.ok, magnet: io.depth.mag, raw: io.depth.raw, deg: r1(io.depth.deg), agc: io.depth.agc, invertDepth: cfg?.invert.depth ?? null };
    default:
      return {};
  }
}
