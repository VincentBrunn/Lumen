// Card 2 (meter checks, typed by hand) and card 11 (all together, run from the page one command at a time).
import { useRef, useState } from "react";
import { Box, Flex, Grid, Input, Text } from "@chakra-ui/react";
import { Circle, CircleCheck, CircleDashed, CircleDot, OctagonX, Play, RefreshCw } from "lucide-react";
import { LIM, type Board, type DeviceEvent } from "../board";
import { useFindings } from "../state/findings";
import { explain, useSession } from "../state/session";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ActionButton, ActionRow, CardFrame, NoteField, StatusChip, Suggestion } from "../ui/kit";
import { STATUS } from "../theme";
import { REASON_WORDS } from "./common";
import { METER_LINES, lineState, type LineState } from "./defs";

// ------------------------------------------------------------------ 2 meter
const LINE_LOOK: Record<LineState, { kind: "unchecked" | "ok" | "attention"; word: string }> = {
  empty: { kind: "unchecked", word: "Not entered" },
  in: { kind: "ok", word: "In range" },
  out: { kind: "attention", word: "Out of range" },
  unreadable: { kind: "attention", word: "Not a number" },
};

export function MeterCard() {
  const meter = useFindings((s) => s.meter);
  const setMeter = useFindings((s) => s.setMeter);
  return (
    <CardFrame
      id="meter"
      wide
      actions={
        <Grid templateColumns={{ base: "1fr", lg: "minmax(0, 1.6fr) minmax(0, 1fr)" }} gap="22px" alignItems="start">
          <Box as="table" w="100%" style={{ borderCollapse: "collapse" }}>
            <Box as="thead">
              <Box as="tr" textAlign="left" fontSize="14px" color="inkMuted">
                <Box as="th" fontWeight="500" pb="6px" pr="12px">
                  Check
                </Box>
                <Box as="th" fontWeight="500" pb="6px" pr="12px">
                  Expected
                </Box>
                <Box as="th" fontWeight="500" pb="6px" pr="12px">
                  Your reading
                </Box>
                <Box as="th" fontWeight="500" pb="6px">
                  Result
                </Box>
              </Box>
            </Box>
            <Box as="tbody">
              {METER_LINES.map((l) => {
                const st = lineState(l, meter[l.id]);
                const look = LINE_LOOK[st];
                return (
                  <Box as="tr" key={l.id} borderTopWidth="1px" borderColor="line" data-testid={`meter-${l.id}`} data-state={st}>
                    <Box as="td" py="7px" pr="12px">
                      <Text fontSize="15px" fontWeight="550">
                        {l.label}
                      </Text>
                      <Text fontSize="13px" color="inkMuted">
                        {l.hint}
                      </Text>
                    </Box>
                    <Box as="td" py="7px" pr="12px" fontSize="15px" whiteSpace="nowrap">
                      {l.expect}
                    </Box>
                    <Box as="td" py="7px" pr="12px">
                      <Flex align="center" gap="6px">
                        <Input
                          size="sm"
                          w="110px"
                          fontSize="15px"
                          value={meter[l.id] ?? ""}
                          onChange={(e) => setMeter(l.id, e.target.value)}
                          aria-label={`${l.label}, reading in ${l.unit}`}
                          inputMode="decimal"
                          borderColor="edge"
                          bg="surface"
                          color="ink"
                          data-testid={`meter-input-${l.id}`}
                        />
                        <Text as="span" fontSize="15px" color="inkMuted">
                          {l.unit}
                        </Text>
                      </Flex>
                    </Box>
                    <Box as="td" py="7px">
                      <StatusChip kind={look.kind} word={look.word} size="sm" />
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
          <Flex direction="column" gap="12px" borderLeftWidth={{ base: 0, lg: "1px" }} borderColor="line" pl={{ base: 0, lg: "22px" }}>
            <Text fontSize="15px" lineHeight="1.45">
              Type the number the meter shows. “OL” (open line) counts as no short. Units are fixed per line: type 1.2k for 1200 Ω.
            </Text>
            <Text fontSize="14px" color="inkMuted" lineHeight="1.45">
              Order from the wiring page: cold checks first (nothing powered), then the buck alone, then Vref with the motors unplugged. Switch 12 V off whenever you plug or unplug a motor: doing it live can destroy the A4988.
            </Text>
            <NoteField id="meter" />
          </Flex>
        </Grid>
      }
    />
  );
}

// ------------------------------------------------------------------ 11 all together
type StepState = "pending" | "running" | "done" | "stopped";
interface SeqStep {
  label: string;
  run: (b: Board) => Promise<DeviceEvent | null>;
}

const endOrThrow = async (p: Promise<{ end: DeviceEvent }>) => (await p).end;

const SEQUENCE: SeqStep[] = [
  { label: "Energise the drivers", run: async (b) => (await b.request("bench.enable", { on: true }), null) },
  { label: "Advance 2 mm toward the phantom", run: (b) => endOrThrow(b.action("bench.adv", { dir: "toward", mm: 2 }, { timeoutMs: 8000 })) },
  { label: "Advance 2 mm back, away from the phantom", run: (b) => endOrThrow(b.action("bench.adv", { dir: "away", mm: 2 }, { timeoutMs: 8000 })) },
  { label: "Rotate 15° θ+", run: (b) => endOrThrow(b.action("bench.rot", { dir: "plus", deg: 15 }, { timeoutMs: 8000 })) },
  { label: "Rotate 15° back, θ−", run: (b) => endOrThrow(b.action("bench.rot", { dir: "minus", deg: 15 }, { timeoutMs: 8000 })) },
  { label: "Attach the servo", run: async (b) => (await b.request("bench.servo.attach"), null) },
  { label: "Gentle press: tip out 5°", run: (b) => endOrThrow(b.action("bench.servo", { dir: "out", deg: 5 }, { timeoutMs: 5000 })) },
  { label: "Tip back in 5°", run: (b) => endOrThrow(b.action("bench.servo", { dir: "in", deg: 5 }, { timeoutMs: 5000 })) },
  {
    label: "Release everything",
    run: async (b) => {
      await b.request("bench.servo.release");
      await b.request("bench.enable", { on: false });
      return null;
    },
  },
];

const RING_N = 12;
const RING_DEG = 30;

const STEP_ICON: Record<StepState, typeof Circle> = { pending: CircleDashed, running: CircleDot, done: CircleCheck, stopped: OctagonX };
const STEP_WORD: Record<StepState, string> = { pending: "Not run", running: "Running", done: "Done", stopped: "Stopped here" };

export function AllTogetherCard() {
  const [steps, setSteps] = useState<StepState[]>(() => SEQUENCE.map(() => "pending"));
  const [outcome, setOutcome] = useState<{ ok: boolean; reason?: string; what: string } | null>(null);
  const [ring, setRing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const lastReason = useRef<string | undefined>(undefined);
  const lm = useFindings((s) => s.landmarks);

  const begin = () => {
    const s = useSession.getState();
    if (!s.board || s.link !== "open") {
      s.setResult("all", "error", "Connect to a board first.");
      return null;
    }
    useSession.setState({ running: "all" });
    useFindings.getState().markTested("all");
    return { board: s.board, stops: s.stopCount };
  };
  const finish = (ok: boolean, what: string, reason?: string) => {
    lastReason.current = reason;
    setOutcome({ ok, reason, what });
    useSession.getState().setResult("all", ok ? "done" : "error", ok ? `${what} completed.` : `${what} stopped ${reason}.`);
    if (useSession.getState().running === "all") useSession.setState({ running: null });
  };

  const runSequence = async () => {
    const ctx = begin();
    if (!ctx) return;
    const st: StepState[] = SEQUENCE.map(() => "pending");
    setSteps([...st]);
    setRing(null);
    useSession.getState().setResult("all", "busy", "Running the sequence. Watch the machine.");
    for (let i = 0; i < SEQUENCE.length; i++) {
      st[i] = "running";
      setSteps([...st]);
      let reason: string | null = null;
      try {
        const end = await SEQUENCE[i].run(ctx.board);
        if (end && end.ev !== "done") reason = end.ev === "stopped" ? REASON_WORDS[String(end.reason)] ?? String(end.reason) : String(end.msg ?? end.code);
      } catch (e) {
        reason = explain(e);
      }
      if (!reason && useSession.getState().stopCount !== ctx.stops) reason = REASON_WORDS.stop;
      if (reason) {
        st[i] = "stopped";
        setSteps([...st]);
        finish(false, "The sequence", `at “${SEQUENCE[i].label}”: ${reason}`);
        return;
      }
      st[i] = "done";
      setSteps([...st]);
    }
    finish(true, "The sequence");
  };

  const runRing = async () => {
    // The board keeps net rotation within ±370° (no slip ring). Turn the way that fits; θ+ first when both do.
    const net = useSession.getState().io?.rot.deg ?? 0;
    const span = RING_N * RING_DEG;
    const first: "plus" | "minus" | null =
      net + span <= LIM.ROT_WIND_LIMIT_DEG ? "plus" : net - span >= -LIM.ROT_WIND_LIMIT_DEG ? "minus" : null;
    if (!first) {
      useSession.getState().setResult("all", "error", `A full ring does not fit: net rotation is ${Math.round(net)}°. Turn back toward 0° on card 5 first.`);
      return;
    }
    const ctx = begin();
    if (!ctx) return;
    const back = first === "plus" ? "minus" : "plus";
    useSession.getState().setResult("all", "busy", `One ring: ${RING_N} × ${RING_DEG}° ${first === "plus" ? "θ+" : "θ−"}, then back. Watch the cable.`);
    const legs: ["plus" | "minus", number][] = [
      [first, RING_N],
      [back, RING_N],
    ];
    for (const [dir, n] of legs) {
      for (let i = 0; i < n; i++) {
        setRing(`${dir === first ? "Out" : "Back"} (${dir === "plus" ? "θ+" : "θ−"}): ${i + 1} of ${n}`);
        let reason: string | null = null;
        try {
          const { end } = await ctx.board.action("bench.rot", { dir, deg: RING_DEG, speed: LIM.ROT_MAX_SPEED_DEG_S }, { timeoutMs: 8000 });
          if (end.ev !== "done") reason = end.ev === "stopped" ? REASON_WORDS[String(end.reason)] ?? String(end.reason) : String(end.msg ?? end.code);
        } catch (e) {
          reason = explain(e);
        }
        if (!reason && useSession.getState().stopCount !== ctx.stops) reason = REASON_WORDS.stop;
        if (reason) {
          const where = `on the way ${dir === first ? "out" : "back"}, at step ${i + 1} of ${n}`;
          setRing(`Stopped ${where}`);
          finish(false, "One ring", `${where}: ${reason}`);
          return;
        }
      }
    }
    try {
      await ctx.board.request("bench.enable", { on: false });
    } catch {
      /* released by idle anyway */
    }
    setRing(`Done: ${RING_N} × ${RING_DEG}° ${first === "plus" ? "θ+" : "θ−"} and back`);
    finish(true, "One ring");
  };

  return (
    <CardFrame
      id="all"
      reason={() => lastReason.current ?? "Stopped by hand"}
      actions={
        <>
          <ActionRow>
            <ActionButton primary onClick={() => setConfirm(true)} testId="all-run">
              <Play size={18} aria-hidden /> Run the sequence
            </ActionButton>
            <ActionButton onClick={runRing} testId="all-ring" title={`12 × 30° θ+ (${lm.plus}), then the same back; θ− first if θ+ would pass the wind limit`}>
              <RefreshCw size={18} aria-hidden /> One ring (12 × 30°)
            </ActionButton>
          </ActionRow>
          <Text fontSize="14px" color="inkMuted">
            One ring turns the shaft a full turn in 30° steps (θ+ unless that would pass the ±370° wind limit), then all the way back, so the cable unwinds.
          </Text>
          <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="The machine will move" confirm="Run the sequence" onConfirm={runSequence}>
            Advance, rotation and the servo will each move a little. The servo may jump to its start position when it is attached. Stop all (Esc) ends the run at
            once.
          </ConfirmDialog>
        </>
      }
      readout={
        <>
          <Box as="ol" listStyleType="none" p="0" m="0" data-testid="all-steps">
            {SEQUENCE.map((s, i) => {
              const Icon = STEP_ICON[steps[i]];
              const stopped = steps[i] === "stopped";
              return (
                <Flex as="li" key={s.label} align="center" gap="8px" py="3px" fontSize="15px" data-state={steps[i]}>
                  <Icon
                    size={18}
                    aria-hidden
                    strokeWidth={2.25}
                    color={stopped ? STATUS.fault : undefined}
                    fill={stopped ? STATUS.fault : "none"}
                    stroke={stopped ? "#FFFFFF" : "currentColor"}
                    style={{ flexShrink: 0, opacity: steps[i] === "pending" ? 0.7 : 1 }}
                  />
                  <Text as="span" fontWeight={steps[i] === "running" ? 650 : 400} color={steps[i] === "pending" ? "inkMuted" : "ink"}>
                    {s.label}
                  </Text>
                  <Text as="span" srOnly>
                    : {STEP_WORD[steps[i]]}
                  </Text>
                </Flex>
              );
            })}
          </Box>
          {ring && (
            <Text fontSize="15px" data-testid="all-ring-progress">
              One ring: {ring}
            </Text>
          )}
        </>
      }
      suggest={
        outcome ? (
          <Suggestion testId="suggest-all">
            {outcome.ok ? (
              <>
                {outcome.what} completed. If every part moved the way its card says, choose “Completed”.
              </>
            ) : (
              <>
                {outcome.what} stopped {outcome.reason}. Choose “Stopped with reason” to record it.
              </>
            )}
          </Suggestion>
        ) : null
      }
    />
  );
}
