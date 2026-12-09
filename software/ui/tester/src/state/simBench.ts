// What a person would see and feel at the simulated bench, for the "Simulated bench" panel and for the hints in
// the Diagnose panels ("on the simulated bench the motor buzzed"). Only fed while a SimBoard is connected.
import { useEffect } from "react";
import { create } from "zustand";
import { SimBoard } from "../board";
import type { MotorFeel, PhysicalState } from "../sim/hardware";
import { useSession } from "./session";

/** How the last move of each part felt. The most telling feel during the move wins (buzzing > turning > free > holding). */
export type ServoFeel = "moved" | "silent" | "stalled";
interface SimBench {
  phys: PhysicalState | null;
  lastFeel: { adv: MotorFeel | null; rot: MotorFeel | null; servo: ServoFeel | null };
}

export const useSimBench = create<SimBench>(() => ({ phys: null, lastFeel: { adv: null, rot: null, servo: null } }));

const RANK: Record<MotorFeel, number> = { holding: 0, free: 1, turning: 2, buzzing: 3 };
const SERVO_RANK: Record<ServoFeel, number> = { moved: 0, silent: 1, stalled: 2 };

/** Subscribe to the simulated board's physical state while one is connected. Call once, in App. */
export function useSimBenchFeed() {
  const board = useSession((s) => s.board);
  useEffect(() => {
    if (!(board instanceof SimBoard)) {
      useSimBench.setState({ phys: null, lastFeel: { adv: null, rot: null, servo: null } });
      return;
    }
    let lastPub = 0;
    const was = { adv: false, rot: false, servo: false };
    const off = board.onPhysical((p) => {
      const io = useSession.getState().io;
      const cur = useSimBench.getState().lastFeel;
      const next = { ...cur };
      for (const a of ["adv", "rot"] as const) {
        const mv = io?.[a].mv ?? false;
        if (mv) {
          const f = p[a].feel;
          next[a] = !was[a] || cur[a] === null || RANK[f] > RANK[cur[a]!] ? f : cur[a];
        }
        was[a] = mv;
      }
      const smv = io?.servo.mv ?? false;
      if (smv && io?.servo.on) {
        const f: ServoFeel = !p.servo.pulses ? "silent" : p.servo.stalled ? "stalled" : "moved";
        next.servo = !was.servo || cur.servo === null || SERVO_RANK[f] > SERVO_RANK[cur.servo] ? f : cur.servo;
      }
      was.servo = smv;
      const changed = next.adv !== cur.adv || next.rot !== cur.rot || next.servo !== cur.servo;
      if (changed || p.t - lastPub >= 200) {
        lastPub = p.t;
        useSimBench.setState({ phys: p, lastFeel: next });
      }
    });
    return () => {
      off();
    };
  }, [board]);
}
