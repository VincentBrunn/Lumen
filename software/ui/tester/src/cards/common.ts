// Helpers the cards share: plain words for how an action ended, and access to the simulated bench.
import { SimBoard, type DeviceEvent, type Hand } from "../board";
import { useSession } from "../state/session";

export const REASON_WORDS: Record<string, string> = {
  stop: "Stop all was pressed",
  heartbeat: "the page went quiet for 2 s, so the board stopped itself",
  home: "the advance home switch read pressed",
};

/** One sentence for the end event of a move. */
export function endWords(end: DeviceEvent, unit: string, doneText: (moved: number) => string): string {
  const moved = typeof end.moved === "number" ? Math.round(end.moved * 100) / 100 : 0;
  if (end.ev === "done") return doneText(moved);
  if (end.ev === "stopped") return `Stopped after ${Math.abs(moved)} ${unit}: ${REASON_WORDS[String(end.reason)] ?? String(end.reason)}.`;
  return `The board reported a problem: ${String(end.msg ?? end.code)} (${String(end.code)}).`;
}

/** The simulated board, when that is what is connected (for the "simulated hands" buttons). */
export function useSimBoard(): SimBoard | null {
  const b = useSession((s) => s.board);
  return b instanceof SimBoard ? b : null;
}

export function simHand(h: Partial<Hand>) {
  const b = useSession.getState().board;
  if (b instanceof SimBoard) b.setHand(h);
}
