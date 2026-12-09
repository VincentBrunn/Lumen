// Cards 7 to 10: the two home inputs, the load cell and the depth encoder. Nothing moves here except on request;
// the page watches the live stream and suggests a verdict from what it saw. The person confirms.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { ArrowLeft, ArrowRight, Crosshair, Hand, Scale } from "lucide-react";
import { useFindings } from "../state/findings";
import { runOnCard, useSession } from "../state/session";
import { CardFrame, ActionButton, ActionRow, Readout, StateReadout, Suggestion, fmt } from "../ui/kit";
import type { CardId } from "./defs";
import { simHand, useSimBoard } from "./common";

/** Counts how often a live value changed since the card was shown (or since `reset`). */
function useChanges(value: boolean | null, resetKey: unknown) {
  const last = useRef<boolean | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (value === null) return;
    if (last.current !== null && last.current !== value) setChanges((n) => n + 1);
    last.current = value;
  }, [value]);
  // A flipped flag changes the reading without anyone touching the part: start counting again.
  useEffect(() => {
    last.current = null;
    setChanges(0);
  }, [resetKey]);
  return { changes, reset: () => setChanges(0) };
}

/** The device's invert flag for a part (null until the config is read). */
const useFlag = (key: "advHome" | "rotHome" | "force" | "depth") => useSession((s) => (s.cfg ? s.cfg.invert[key] : null));

/** Sim-only helper: a person's hand at the bench, clearly marked as simulated. */
function SimHands({ children }: { children: ReactNode }) {
  const sim = useSimBoard();
  if (!sim) return null;
  return (
    <Box borderWidth="1.5px" borderStyle="dashed" borderColor="edge" borderRadius="10px" px="10px" py="8px" data-testid="sim-hands">
      <Flex align="center" gap="6px" fontSize="13px" color="inkMuted" mb="6px" fontWeight="500">
        <Hand size={15} aria-hidden /> Simulated board: your hand
      </Flex>
      <Flex gap="8px" wrap="wrap">
        {children}
      </Flex>
    </Box>
  );
}

function HoldToggle({ label, on, set, testId }: { label: string; on: boolean; set: (v: boolean) => void; testId: string }) {
  return (
    <Button size="sm" fontSize="14px" variant="outline" borderColor="edge" color={on ? "onInk" : "ink"} bg={on ? "ink" : "surface"} aria-pressed={on} onClick={() => set(!on)} data-testid={testId}>
      {label}
    </Button>
  );
}

// ------------------------------------------------------------------ 7, 8 home inputs
function HomeCard({ id, which }: { id: CardId; which: "advHome" | "rotHome" }) {
  const st = useSession((s) => (s.io ? s.io[which] : null));
  const err = useSession((s) => s.partErrors[which]);
  const markTested = useFindings((s) => s.markTested);
  const flag = useFlag(which);
  const { changes, reset } = useChanges(st ? st.on : null, flag);
  const [held, setHeld] = useState(false);
  const adv = which === "advHome";
  const onWord = adv ? "Pressed" : "In slot";
  const offWord = adv ? "Not pressed" : "Clear";
  useEffect(() => {
    if (changes > 0) markTested(id);
  }, [changes, id, markTested]);
  const hold = (v: boolean) => {
    setHeld(v);
    simHand(adv ? { advSwitch: v } : { rotVane: v });
  };
  return (
    <CardFrame
      id={id}
      actions={
        <>
          <Text fontSize="15px" lineHeight="1.45">
            {adv
              ? "No buttons here. Press and release the lever by hand, slowly, a few times."
              : "No buttons here. Pass the vane (or a piece of card) through the slot and out again, a few times."}
          </Text>
          <SimHands>
            <HoldToggle label={adv ? "Hold the lever down" : "Hold a card in the slot"} on={held} set={hold} testId={`sim-hold-${id}`} />
          </SimHands>
          {err && <Text fontSize="15px">{err}</Text>}
        </>
      }
      readout={
        <>
          <StateReadout label="State now" active={st ? st.on : null} activeWord={onWord} restWord={offWord} testId={`${id}-state`} />
          <Flex gap="24px" wrap="wrap">
            <Readout label={adv ? "Presses seen" : "Passes seen"} value={st ? String(st.n) : "–"} sub="since power-up" testId={`${id}-count`} />
            <Readout label={`Pin level (GPIO${adv ? 14 : 18})`} value={st ? (st.raw ? "High" : "Low") : "–"} />
          </Flex>
        </>
      }
      suggest={
        changes > 0 ? (
          <Suggestion testId={`suggest-${id}`}>
            The page saw the state change {changes} time{changes === 1 ? "" : "s"}. If it read “{onWord}” while you {adv ? "held the lever" : "held the vane in the slot"}, choose
            “Changes when pressed”; if it read “{onWord}” at rest, choose “Reads backwards”.{" "}
            <Button variant="plain" size="xs" fontSize="14px" textDecoration="underline" color="ink" px="0" h="auto" onClick={reset}>
              Count again
            </Button>
          </Suggestion>
        ) : st ? (
          <Suggestion testId={`suggest-${id}`}>No change seen yet.</Suggestion>
        ) : null
      }
    />
  );
}

export const AdvHomeCard = () => <HomeCard id="advHome" which="advHome" />;
export const RotHomeCard = () => <HomeCard id="rotHome" which="rotHome" />;

// ------------------------------------------------------------------ 9 load cell
const PUSH_COUNTS = 2000; // a change this large counts as "the reading moved" (assumption, logged)
/** A push must exceed this many times the rest noise (peak to peak) as well. */
const NOISE_MARGIN = 2.5;
/** io samples (10 Hz) the rest noise is taken over, and how many before it is trusted. */
const NOISE_WINDOW = 20;
const NOISE_MIN_SAMPLES = 5;

export function ForceCard() {
  const f = useSession((s) => s.io?.force ?? null);
  const err = useSession((s) => s.partErrors.force);
  const markTested = useFindings((s) => s.markTested);
  // Changes are judged against the reading when the card was first shown or last tared, not against zero:
  // before a tare the value is the raw count.
  // The baseline remembers the flag it was taken under: a flipped sign moves the reading by itself.
  const [base, setBase] = useState<{ v: number; flag: boolean | null } | null>(null);
  const [range, setRangeState] = useState<{ hi: number; lo: number } | null>(null);
  // The effect below runs on every sample. It sets state only when a value really changes: a setState on every
  // sample keeps React's passive-update chain going on a slow machine ("Maximum update depth exceeded").
  const rangeRef = useRef<{ hi: number; lo: number } | null>(null);
  const setRange = (r: { hi: number; lo: number } | null) => {
    rangeRef.current = r;
    setRangeState(r);
  };
  const [push, setPush] = useState(false);
  const [tared, setTared] = useState(false);
  const flag = useFlag("force");
  // The noise at rest: the median of the last NOISE_WINDOW peak-to-peak values. A push only raises the
  // peak-to-peak for the 200 ms its step sits in the firmware's 16-sample window (2 of 20 values), so the median is
  // the rest noise. (The minimum flickers: a 16-sample window now and then happens to be quiet.)
  const noiseHist = useRef<number[]>([]);
  const [restNoise, setRestNoise] = useState(0);
  // A change counts as a push only well clear of the noise (else a noisy cell "rises" with nobody touching it).
  const threshold = Math.max(PUSH_COUNTS, Math.round(NOISE_MARGIN * restNoise));
  // Only a new sample may (re)set the baseline: when the flag flips, the sample on screen is still the old one.
  const seen = useRef<unknown>(null);
  // Whether the last sample came from a working HX711 (sending, not railed). A change either way re-takes the
  // baseline: a railed reading (±8388607) must not count as a push, now or after the wire is fixed.
  const healthy = useRef<boolean | null>(null);
  // A tare that finished after the last unhealthy sample already took a good baseline (zero). The io stream can
  // bring the first healthy sample after that tare, or even while the person already pushes: keep the tare's zero.
  const taredSinceUnhealthy = useRef(false);
  useEffect(() => {
    if (!f || f === seen.current) return;
    seen.current = f;
    const nowHealthy = f.ok && !f.rail;
    const changed = healthy.current !== null && healthy.current !== nowHealthy;
    healthy.current = nowHealthy;
    if (!nowHealthy) {
      taredSinceUnhealthy.current = false;
      return;
    }
    if (changed) {
      noiseHist.current = [];
      if (!taredSinceUnhealthy.current) {
        setBase({ v: f.val, flag });
        setRange(null);
        return;
      }
    }
    noiseHist.current = [...noiseHist.current.slice(-(NOISE_WINDOW - 1)), f.noise];
    const sorted = [...noiseHist.current].sort((a, b) => a - b);
    const quiet = sorted.length >= NOISE_MIN_SAMPLES ? sorted[Math.floor(sorted.length / 2)] : 0;
    // hysteresis: the median wanders a little on a noisy cell; a state update per sample is what to avoid
    if (Math.abs(quiet - restNoise) > Math.max(50, 0.1 * restNoise)) setRestNoise(quiet);
    if (base === null || base.flag !== flag) {
      setBase({ v: f.val, flag });
      setRange(null);
      return;
    }
    const dv = f.val - base.v;
    const r = rangeRef.current;
    if (!r || dv > r.hi || dv < r.lo) setRange(r ? { hi: Math.max(r.hi, dv), lo: Math.min(r.lo, dv) } : { hi: dv, lo: dv });
    if (Math.abs(dv) > Math.max(PUSH_COUNTS, NOISE_MARGIN * quiet)) markTested("force");
    // (restNoise is read only to skip a needless update; it is not a trigger)
  }, [f, base, flag, markTested]);
  const tare = () =>
    runOnCard(
      "force",
      "Taring: averaging 16 samples with nothing on the tip…",
      async (b) => {
        let last: unknown = null;
        for (let i = 0; i < 3; i++) {
          try {
            return await b.action("bench.tare", {}, { timeoutMs: 4000 });
          } catch (e) {
            last = e;
            // Right after boot the HX711 may not have a first sample yet: try again shortly.
            if ((e as { code?: string }).code !== "not_ready") throw e;
            await new Promise((r) => setTimeout(r, 300));
          }
        }
        throw last;
      },
      (r) => {
        setRange(null);
        setBase({ v: 0, flag: useSession.getState().cfg?.invert.force ?? null });
        setTared(r.end.ev === "tare");
        taredSinceUnhealthy.current = r.end.ev === "tare";
        return r.end.ev === "tare" ? `Tared at ${String(r.end.offset)} counts. Now push the tip.` : `Tare failed: ${String(r.end.msg ?? r.end.code)}.`;
      },
    );
  const pushTip = (v: boolean) => {
    setPush(v);
    simHand({ tipPushN: v ? 1 : 0 });
  };
  const noisy = f?.ok && restNoise >= PUSH_COUNTS;
  // A railed reading cannot show a push (and a tare there only zeroes the rail): say that instead of "no push seen".
  const pushHint = f?.rail
    ? "The reading is stuck at full scale, so a push cannot show. Choose “Doesn’t change”; its Diagnose list starts with this."
    : range && range.hi > threshold
      ? `The reading rose by up to ${Math.round(range.hi)} counts. If that was while you pushed, choose “Rises when pushed”.`
      : range && range.lo < -threshold
        ? `The reading fell by up to ${Math.round(-range.lo)} counts. If that was while you pushed, choose “Falls when pushed”.`
        : f && f.ok
          ? `No push seen yet (no change over ${threshold} counts).`
          : null;
  const hint =
    noisy && pushHint
      ? `Noisy: about ${restNoise} counts peak to peak with nothing on the tip, so a push must move the reading more than ${threshold} counts. Fix it before scanning: re-seat the four load cell wires, join HX711 GND to ESP32 GND. ${pushHint}`
      : pushHint;
  return (
    <CardFrame
      id="force"
      actions={
        <>
          <ActionRow>
            <ActionButton primary onClick={tare} testId="force-tare">
              <Scale size={18} aria-hidden /> Tare
            </ActionButton>
          </ActionRow>
          <SimHands>
            <HoldToggle label="Push the tip (about 1 N)" on={push} set={pushTip} testId="sim-push-force" />
          </SimHands>
          {err && <Text fontSize="15px">{err}</Text>}
        </>
      }
      readout={
        <>
          <Readout label={tared ? "Reading since tare" : "Reading (not tared yet)"} value={f?.ok ? (f.val > 0 ? "+" : "") + Math.round(f.val) : "–"} unit="counts" sub="Should rise when you push. Nominal, not calibrated." testId="force-val" />
          <Flex gap="24px" wrap="wrap">
            <Readout label="Raw" value={f ? String(f.raw) : "–"} />
            <Readout label="Noise (p-p)" value={f ? String(f.noise) : "–"} unit="counts" />
            <Readout label="Rate" value={f ? String(f.sps) : "–"} unit="/s" sub={f && f.sps > 0 && f.sps < 40 ? "10/s: the HX711 RATE pin is low (80/s wanted)." : undefined} />
          </Flex>
          <StateReadout label="HX711" active={f ? f.ok && !f.rail : null} activeWord="Sending samples" restWord={f?.rail ? "At full scale" : "No samples"} />
        </>
      }
      suggest={hint ? <Suggestion testId="suggest-force">{hint}</Suggestion> : null}
    />
  );
}

// ------------------------------------------------------------------ 10 depth
const MAG_WORDS: Record<string, string> = { ok: "Detected", weak: "Too far (weak)", strong: "Too close (strong)", none: "Not detected" };
const DEPTH_MOVE_DEG = 2;

export function DepthCard() {
  const d = useSession((s) => s.io?.depth ?? null);
  const attached = useSession((s) => s.io?.servo.on ?? false);
  const err = useSession((s) => s.partErrors.depth);
  const markTested = useFindings((s) => s.markTested);
  const flag = useFlag("depth");
  // The mark remembers the flag it was taken under: a flipped sign moves the angle by itself.
  const [base, setBase] = useState<{ v: number; flag: boolean | null } | null>(null);
  const fresh = base !== null && base.flag === flag;
  const delta = d && d.ok && fresh ? d.deg - base.v : null;
  // Only a new sample may (re)set the mark: when the flag flips, the sample on screen is still the old one.
  const seen = useRef<unknown>(null);
  useEffect(() => {
    if (!d?.ok || d === seen.current) return;
    seen.current = d;
    if (!fresh) setBase({ v: d.deg, flag });
  }, [d, fresh, flag]);
  useEffect(() => {
    if (delta !== null && Math.abs(delta) > DEPTH_MOVE_DEG) markTested("depth");
  }, [delta, markTested]);
  const step = (dir: "out" | "in") =>
    runOnCard(
      "depth",
      dir === "out" ? "Tip out 5° with the servo…" : "Tip back in 5° with the servo…",
      (b) => b.action("bench.servo", { dir, deg: 5 }, { timeoutMs: 5000 }),
      () => (dir === "out" ? "Tip stepped out 5°. The angle should have risen." : "Tip stepped back in 5°. The angle should have fallen."),
    );
  const hint =
    delta === null
      ? null
      : delta > DEPTH_MOVE_DEG
        ? `The angle rose ${fmt(delta, 1)}° since you marked it. If the tip went out, choose “Rises as tip goes out”.`
        : delta < -DEPTH_MOVE_DEG
          ? `The angle fell ${fmt(-delta, 1)}° since you marked it. If the tip went out, choose “Falls”.`
          : "No change seen since you marked it.";
  return (
    <CardFrame
      id="depth"
      actions={
        <>
          <ActionRow>
            <ActionButton onClick={() => d?.ok && setBase({ v: d.deg, flag })} disabled={!d?.ok} testId="depth-mark">
              <Crosshair size={18} aria-hidden /> Mark the angle now
            </ActionButton>
          </ActionRow>
          <ActionRow>
            <ActionButton onClick={() => step("out")} disabled={!attached} testId="depth-out" title={attached ? undefined : "Attach the servo on card 6 first"}>
              <ArrowRight size={18} aria-hidden /> Tip out 5°
            </ActionButton>
            <ActionButton onClick={() => step("in")} disabled={!attached} testId="depth-in" title={attached ? undefined : "Attach the servo on card 6 first"}>
              <ArrowLeft size={18} aria-hidden /> Tip back in 5°
            </ActionButton>
          </ActionRow>
          {!attached && (
            <Text fontSize="14px" color="inkMuted">
              To move the tip from here, attach the servo on card 6 first. Or turn the pinion by hand.
            </Text>
          )}
          {err && <Text fontSize="15px">{err}</Text>}
        </>
      }
      readout={
        <>
          <Flex gap="24px" wrap="wrap">
            <StateReadout label="AS5600 on I²C" active={d ? d.ok : null} activeWord="Found" restWord="Not found" testId="depth-found" />
            {/* With the AS5600 not answering there is no magnet status to show: "Not detected" would blame the magnet */}
            <Readout
              label="Magnet"
              value={d && d.ok ? MAG_WORDS[d.mag] ?? d.mag : "–"}
              sub={d ? (d.ok ? `gain ${d.agc} of 128 (about 64 is right)` : "Unknown: the AS5600 is not answering") : undefined}
              testId="depth-mag"
            />
          </Flex>
          <Flex gap="24px" wrap="wrap">
            <Readout label="Change since mark" value={delta === null ? "–" : (delta > 0 ? "+" : "") + fmt(delta, 1)} unit="°" sub="Should rise as the tip goes out." testId="depth-delta" />
            <Readout label="Angle" value={d?.ok ? fmt(d.deg, 1) : "–"} unit="°" sub={d?.ok ? `raw ${d.raw} of 4095` : undefined} />
          </Flex>
        </>
      }
      suggest={hint ? <Suggestion testId="suggest-depth">{hint}</Suggestion> : null}
    />
  );
}
