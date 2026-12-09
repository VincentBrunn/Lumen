import { readIo, type ActionResult } from "../src/board/board";
import type { CommandName, DeviceEvent, IoEvent } from "../src/board/protocol";
import { SimBoard, type SimBoardOptions } from "../src/board/simBoard";

/** An open SimBoard on a manual clock (time only moves in `advance`), no automatic heartbeat. */
export async function openSim(opts: SimBoardOptions = {}) {
  const board = new SimBoard({ clock: "manual", heartbeatMs: 0, ...opts });
  const events: DeviceEvent[] = [];
  board.onEvent((e) => events.push(e));
  board.powerOn();
  board.advance(100); // the board has been up a moment when the page connects
  await board.open();
  return { board, events };
}

/** Let time pass while the host keeps the link alive (a ping every 500 ms), like the page does. */
export function alive(board: SimBoard, ms: number) {
  for (let t = 0; t < ms; t += 500) {
    void board.request("ping").catch(() => undefined);
    board.advance(Math.min(500, ms - t));
  }
}

/** Start an action, let `ms` of board time pass with the link alive, and return how it ended. */
export async function act(board: SimBoard, cmd: CommandName, args: Record<string, unknown>, ms: number): Promise<ActionResult> {
  const p = board.action(cmd, args);
  alive(board, ms);
  return p;
}

export const io = (board: SimBoard): Promise<IoEvent> => readIo(board);
