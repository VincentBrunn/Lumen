// Cards 1, 3, 4, 5 and 6: the board itself, the driver enable line, the two steppers and the press servo.
import { useState } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { ArrowLeft, ArrowRight, CircleDot, Lightbulb, Pencil, Power, PowerOff, Radar, ScanLine, Unplug } from "lucide-react";
import { LIM, saveConfig, type AdvDir, type RotDir, type ServoDir } from "../board";
import { useFindings, type Landmarks } from "../state/findings";
import { useUi } from "../state/ui";
import { runOnCard, useSession } from "../state/session";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ActionButton, ActionRow, CardFrame, Readout, StateReadout, StepSizes, fmt } from "../ui/kit";
import { endWords } from "./common";

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;

// ------------------------------------------------------------------ 1 board
export function BoardCard() {
  const hello = useSession((s) => s.hello);
  const t = useSession((s) => s.io?.t ?? null);
  const i2c = useFindings((s) => s.cards.board.readings.i2c);
  const setReadings = useFindings((s) => s.setReadings);

  const identify = () =>
    runOnCard(
      "board",
      "Blinking the RGB LED 5 times…",
      (b) => b.action("bench.identify", {}, { timeoutMs: 6000 }),
      (r) => (r.end.ev === "done" ? "Done. The RGB LED should have blinked white 5 times." : endWords(r.end, "", () => "")),
    );
  const scan = () =>
    runOnCard(
      "board",
      "Scanning the I²C bus…",
      (b) => b.action("bench.i2c.scan", {}, { timeoutMs: 6000 }),
      (r) => {
        const found = Array.isArray(r.end.found) ? (r.end.found as number[]) : [];
        const text = r.end.bus === "stuck" ? "bus stuck" : found.length ? found.map(hex).join(", ") : "nothing";
        setReadings("board", { i2c: text });
        if (r.end.bus === "stuck") return "The I²C bus is stuck: SDA or SCL is held low. See card 10.";
        if (found.includes(0x36)) return `Found ${text}. 0x36 is the AS5600 encoder.`;
        return found.length ? `Found ${text}, but not the AS5600 at 0x36. See card 10.` : "Found nothing on the bus. The AS5600 should answer at 0x36. See card 10.";
      },
    );

  return (
    <CardFrame
      id="board"
      actions={
        <ActionRow>
          <ActionButton primary onClick={identify} testId="board-identify">
            <Lightbulb size={18} aria-hidden /> Identify (blink LED)
          </ActionButton>
          <ActionButton onClick={scan} testId="board-scan">
            <Radar size={18} aria-hidden /> I²C scan
          </ActionButton>
        </ActionRow>
      }
      readout={
        <>
          <Flex gap="24px" wrap="wrap">
            <Readout label="Firmware" value={hello?.fw ?? "–"} sub={hello ? `protocol ${hello.proto}, ${hello.board}` : "not connected"} testId="board-fw" />
            <Readout label="Last reset reason" value={hello?.reset ?? "–"} sub={hello?.reset === "brownout" ? "A brownout points at the supply." : undefined} />
          </Flex>
          <Flex gap="24px" wrap="wrap">
            <Readout label="Up for" value={t === null ? "–" : fmt(t / 1000, 0)} unit="s" />
            <Readout label="I²C scan found" value={typeof i2c === "string" ? i2c : "–"} testId="board-i2c" />
          </Flex>
        </>
      }
    />
  );
}

// ------------------------------------------------------------------ 3 enable
export function EnableCard() {
  const en = useSession((s) => s.io?.en ?? null);
  const inv = useSession((s) => s.cfg?.invert.enable ?? null);
  const set = (on: boolean) =>
    runOnCard(
      "enable",
      on ? "Energising both drivers…" : "Releasing both drivers…",
      (b) => b.request("bench.enable", { on }),
      () => (on ? "Energised. Both shafts should now resist turning by hand." : "Released. Both shafts should turn freely by hand."),
    );
  return (
    <CardFrame
      id="enable"
      actions={
        <>
          <ActionRow>
            <ActionButton primary onClick={() => set(true)} testId="enable-on">
              <Power size={18} aria-hidden /> Energise both motors
            </ActionButton>
            <ActionButton onClick={() => set(false)} testId="enable-off">
              <PowerOff size={18} aria-hidden /> Release
            </ActionButton>
          </ActionRow>
          <Text fontSize="14px" color="inkMuted">
            The board releases the motors by itself after {LIM.IDLE_RELEASE_MS / 1000} s with nothing moving.
          </Text>
        </>
      }
      readout={
        <>
          <StateReadout label="The board says the drivers are" active={en} activeWord="Energised" restWord="Released" testId="enable-state" />
          <Readout label="EN line polarity" value={inv === null ? "–" : inv ? "Active high" : "Active low"} sub={inv ? "Flipped by a fix (invert.enable on)" : "A4988 default (invert.enable off)"} />
        </>
      }
    />
  );
}

// ------------------------------------------------------------------ 4 advance
const ADV_STEPS = [1, 5, 10] as const;
export function AdvanceCard() {
  const [mm, setMm] = useState<(typeof ADV_STEPS)[number]>(1);
  const io = useSession((s) => s.io);
  const setReadings = useFindings((s) => s.setReadings);
  const move = (dir: AdvDir) => {
    const words = dir === "toward" ? "toward the phantom" : "away from the phantom";
    return runOnCard(
      "adv",
      `Moving ${mm} mm ${words}…`,
      (b) => b.action("bench.adv", { dir, mm }, { timeoutMs: (mm / LIM.ADV_DEFAULT_SPEED_MM_S) * 1000 + 6000 }),
      (r) => {
        setReadings("adv", { lastMove: `${dir} ${mm} mm`, lastMoved: typeof r.end.moved === "number" ? r.end.moved : null, lastEnd: r.end.ev });
        return endWords(r.end, "mm", (m) => `Stepped ${Math.abs(m)} mm ${words}. Did the carriage go that way?`);
      },
    );
  };
  return (
    <CardFrame
      id="adv"
      actions={
        <>
          <StepSizes label="Step size" value={mm} options={ADV_STEPS} unit="mm" onChange={setMm} />
          <ActionRow>
            <ActionButton primary onClick={() => move("toward")} testId="adv-toward">
              <ArrowRight size={18} aria-hidden /> Toward phantom
            </ActionButton>
            <ActionButton onClick={() => move("away")} testId="adv-away">
              <ArrowLeft size={18} aria-hidden /> Away from phantom
            </ActionButton>
          </ActionRow>
          <Text fontSize="14px" color="inkMuted">
            {LIM.ADV_DEFAULT_SPEED_MM_S} mm/s. The board refuses “away” while the home switch reads pressed.
          </Text>
        </>
      }
      readout={
        <>
          <Readout label="Net travel since power-up" value={fmt(io?.adv.mm, 2)} unit="mm" sub="+ is toward the phantom. Counted in motor steps, not measured." testId="adv-mm" />
          <StateReadout label="Carriage" active={io ? io.adv.mv : null} activeWord="Moving" restWord="Still" />
          <StateReadout label="Home switch" active={io ? io.advHome.on : null} activeWord="Pressed" restWord="Not pressed" />
        </>
      }
    />
  );
}

// ------------------------------------------------------------------ 5 rotation
const ROT_STEPS = [5, 15, 45] as const;

/** End view from the drive end: θ+ moves the top of the shaft to the right. Fixes the viewpoint for the words. */
function EndView({ lm }: { lm: Landmarks }) {
  return (
    <Flex gap="12px" align="center" data-testid="rot-endview">
      <svg width="112" height="104" viewBox="0 0 112 104" role="img" aria-label={`End view from the drive end, looking toward the phantom: theta plus is ${lm.plus}, theta minus is ${lm.minus}.`}>
        <defs>
          <marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
          </marker>
        </defs>
        <g fill="none" stroke="currentColor">
          <circle cx="56" cy="58" r="26" strokeWidth="2" />
          <circle cx="56" cy="58" r="3" fill="currentColor" stroke="none" />
          <circle cx="56" cy="32" r="5" fill="currentColor" stroke="none" />
          {/* θ+ : clockwise from the top, toward the viewer's right */}
          <path d="M62 16 A42 42 0 0 1 94 40" strokeWidth="2.5" markerEnd="url(#ah)" />
          {/* θ− : counter to it, toward the left */}
          <path d="M50 16 A42 42 0 0 0 18 40" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#ah)" />
        </g>
        <text x="98" y="22" fontSize="14" fontWeight="650" fill="currentColor" textAnchor="middle">
          θ+
        </text>
        <text x="14" y="22" fontSize="14" fill="currentColor" textAnchor="middle">
          θ−
        </text>
      </svg>
      <Box fontSize="14px" lineHeight="1.4" maxW="260px">
        <Text color="inkMuted">Seen standing at the drive end, looking toward the phantom. The dot marks the top of the shaft.</Text>
        <Text mt="4px" data-testid="rot-words">
          <Text as="span" fontWeight="650">θ+</Text> {lm.plus}
          <br />
          <Text as="span" fontWeight="650">θ−</Text> {lm.minus}
        </Text>
        <Button
          variant="plain"
          size="xs"
          fontSize="14px"
          color="ink"
          textDecoration="underline"
          px="0"
          h="auto"
          mt="2px"
          gap="4px"
          onClick={() => useUi.getState().setSettingsOpen(true)}
          data-testid="rot-rename"
        >
          <Pencil size={13} aria-hidden /> Rename these words
        </Button>
      </Box>
    </Flex>
  );
}

export function RotationCard() {
  const [deg, setDeg] = useState<(typeof ROT_STEPS)[number]>(15);
  const io = useSession((s) => s.io);
  const lm = useFindings((s) => s.landmarks);
  const setReadings = useFindings((s) => s.setReadings);
  const turn = (dir: RotDir) => {
    const words = dir === "plus" ? `θ+ (${lm.plus})` : `θ− (${lm.minus})`;
    return runOnCard(
      "rot",
      `Turning ${deg}° ${words}…`,
      (b) => b.action("bench.rot", { dir, deg }, { timeoutMs: (deg / LIM.ROT_DEFAULT_SPEED_DEG_S) * 1000 + 6000 }),
      (r) => {
        setReadings("rot", { lastMove: `${dir} ${deg}°`, lastMoved: typeof r.end.moved === "number" ? r.end.moved : null, lastEnd: r.end.ev });
        return endWords(r.end, "°", (m) => `Stepped ${Math.abs(m)}° ${words}. Did the top of the shaft go that way?`);
      },
    );
  };
  const net = io?.rot.deg ?? null;
  return (
    <CardFrame
      id="rot"
      actions={
        <>
          <EndView lm={lm} />
          <StepSizes label="Step size" value={deg} options={ROT_STEPS} unit="°" onChange={setDeg} />
          <ActionRow>
            <ActionButton primary onClick={() => turn("plus")} testId="rot-plus">
              θ+ ({lm.plus})
            </ActionButton>
            <ActionButton onClick={() => turn("minus")} testId="rot-minus">
              θ− ({lm.minus})
            </ActionButton>
          </ActionRow>
        </>
      }
      readout={
        <>
          <Readout label="Net rotation since power-up" value={fmt(net, 1)} unit="°" sub="+ is θ+. Counted in motor steps, not measured." testId="rot-deg" />
          <Readout label="Before the cable wind limit" value={net === null ? "–" : fmt(LIM.ROT_WIND_LIMIT_DEG - Math.abs(net), 0)} unit="°" sub={`The board keeps net rotation within ±${LIM.ROT_WIND_LIMIT_DEG}° (no slip ring).`} />
          <StateReadout label="Shaft" active={io ? io.rot.mv : null} activeWord="Turning" restWord="Still" />
        </>
      }
    />
  );
}

// ------------------------------------------------------------------ 6 servo
const SERVO_STEPS = [1, 2, 5] as const;
export function ServoCard() {
  const [deg, setDeg] = useState<(typeof SERVO_STEPS)[number]>(2);
  const [confirm, setConfirm] = useState(false);
  const io = useSession((s) => s.io);
  const cfg = useSession((s) => s.cfg);
  const attached = io?.servo.on ?? false;
  const start = cfg?.servo.startUs ?? LIM.SERVO_DEFAULT_START_US;

  const attach = () => runOnCard("servo", "Attaching the servo…", (b) => b.request("bench.servo.attach"), (r) => `Attached at ${String(r.ack.us ?? "?")} µs. Now step the tip.`);
  const step = (dir: ServoDir) =>
    runOnCard(
      "servo",
      dir === "out" ? `Tip out ${deg}°…` : `Tip back in ${deg}°…`,
      (b) => b.action("bench.servo", { dir, deg }, { timeoutMs: 5000 }),
      (r) =>
        endWords(r.end, "", () => `Stepped ${deg}° ${dir === "out" ? "out toward the wall" : "back in"}: pulse now ${String(r.end.us)} µs. Did the tip go that way?`),
    );
  const mark = (limit: ServoDir) =>
    runOnCard(
      "servo",
      `Marking the ${limit} limit…`,
      async (b) => {
        await b.request("bench.servo.mark", { limit });
        return saveConfig(b);
      },
      (c) => {
        useSession.getState().setCfg(c.cfg, c.saved);
        const us = limit === "out" ? (c.cfg.invert.servo ? c.cfg.servo.minUs : c.cfg.servo.maxUs) : c.cfg.invert.servo ? c.cfg.servo.maxUs : c.cfg.servo.minUs;
        return `${limit === "out" ? "Out" : "In"} limit set at ${us} µs and saved on the board.`;
      },
    );
  const clear = () =>
    runOnCard(
      "servo",
      "Clearing the limits…",
      async (b) => {
        await b.request("bench.servo.clear");
        return saveConfig(b);
      },
      (c) => {
        useSession.getState().setCfg(c.cfg, c.saved);
        return `Limits cleared to ${LIM.SERVO_HARD_MIN_US}–${LIM.SERVO_HARD_MAX_US} µs and saved.`;
      },
    );
  const release = () => runOnCard("servo", "Releasing the servo…", (b) => b.request("bench.servo.release"), () => "Released: no more pulses, the tip is free.");

  const outUs = cfg ? (cfg.invert.servo ? cfg.servo.minUs : cfg.servo.maxUs) : null;
  const inUs = cfg ? (cfg.invert.servo ? cfg.servo.maxUs : cfg.servo.minUs) : null;
  return (
    <CardFrame
      id="servo"
      actions={
        <>
          <ActionRow>
            <ActionButton primary={!attached} onClick={() => setConfirm(true)} disabled={attached} testId="servo-attach">
              <CircleDot size={18} aria-hidden /> {attached ? "Attached" : "Attach servo"}
            </ActionButton>
            <ActionButton onClick={release} disabled={!attached} testId="servo-release">
              <Unplug size={18} aria-hidden /> Release
            </ActionButton>
          </ActionRow>
          <StepSizes label="Step size" value={deg} options={SERVO_STEPS} unit="°" onChange={setDeg} />
          <ActionRow>
            <ActionButton primary={attached} onClick={() => step("out")} disabled={!attached} testId="servo-out">
              <ArrowRight size={18} aria-hidden /> Tip out toward wall
            </ActionButton>
            <ActionButton onClick={() => step("in")} disabled={!attached} testId="servo-in">
              <ArrowLeft size={18} aria-hidden /> Tip back in
            </ActionButton>
          </ActionRow>
          <ActionRow>
            <ActionButton onClick={() => mark("out")} disabled={!attached} testId="servo-mark-out">
              <ScanLine size={18} aria-hidden /> Set out limit here
            </ActionButton>
            <ActionButton onClick={() => mark("in")} disabled={!attached} testId="servo-mark-in">
              <ScanLine size={18} aria-hidden /> Set in limit here
            </ActionButton>
            <Button variant="ghost" size="md" fontSize="15px" color="ink" onClick={clear} disabled={!cfg || (!cfg.servo.inSet && !cfg.servo.outSet)} data-testid="servo-clear">
              Clear limits
            </Button>
          </ActionRow>
          <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="The servo will jump" confirm="Attach servo" onConfirm={attach}>
            A hobby servo jumps at full speed to its first pulse ({start} µs, or the last position this session). Keep fingers clear of the rack and the tip.
          </ConfirmDialog>
        </>
      }
      readout={
        <>
          <Flex gap="24px" wrap="wrap">
            <Readout label="Pulse" value={io ? String(io.servo.us) : "–"} unit="µs" sub={attached ? (io?.servo.mv ? "Moving" : "Holding") : "Not attached: no pulses"} testId="servo-us" />
            <Readout label="At a limit" value={io?.servo.at ? (io.servo.at === "out" ? "Out" : "In") : "No"} />
          </Flex>
          <Box>
            <Text fontSize="14px" color="inkMuted" fontWeight="500">
              Limits on the board
            </Text>
            <Text fontSize="16px" mt="2px" data-testid="servo-limits">
              Out: {outUs ?? "–"} µs {cfg?.servo.outSet ? "(set)" : "(not set yet)"}
              <br />
              In: {inUs ?? "–"} µs {cfg?.servo.inSet ? "(set)" : "(not set yet)"}
            </Text>
            <Text fontSize="14px" color="inkMuted" mt="2px">
              Scans refuse to press until both limits are set.
            </Text>
          </Box>
        </>
      }
    />
  );
}
