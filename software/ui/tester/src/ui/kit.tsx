// Building blocks every card uses: the frame, the status chip, readouts, the verdict picker, the fix panel,
// the note, the result line and the step-size control.
import { useId, type ReactNode } from "react";
import { Box, Button, Field, Flex, Grid, SegmentGroup, Spinner, Text, Textarea } from "@chakra-ui/react";
import { ArrowLeftRight, Circle, CircleCheck, CircleDashed, CircleDot, Diamond, OctagonX, RotateCcw, Wrench } from "lucide-react";
import { applyFlag, getConfig, type ConfigKey } from "../board";
import { cardDef, type CardId, type Verdict } from "../cards/defs";
import { snapshot } from "../cards/snapshot";
import { statusOf, useFindings, type Reading, type StatusKind } from "../state/findings";
import { explain, useSession } from "../state/session";
import { STATUS } from "../theme";
import { DiagnosePanel } from "./DiagnosePanel";
import { DIAGNOSE } from "../cards/diagnose";

// ---------------------------------------------------------------- status chip
export const STATUS_LOOK: Record<StatusKind, { Icon: typeof Circle; bg: string; fg: string; border: string }> = {
  unchecked: { Icon: CircleDashed, bg: "transparent", fg: "var(--chakra-colors-ink)", border: "var(--chakra-colors-edge)" },
  ok: { Icon: CircleCheck, bg: STATUS.ok, fg: "#FFFFFF", border: STATUS.ok },
  reversed: { Icon: ArrowLeftRight, bg: STATUS.caution, fg: "#000000", border: STATUS.caution },
  dead: { Icon: OctagonX, bg: STATUS.fault, fg: "#FFFFFF", border: STATUS.fault },
  retest: { Icon: RotateCcw, bg: STATUS.notice, fg: "#000000", border: STATUS.notice },
  attention: { Icon: Diamond, bg: STATUS.caution, fg: "#000000", border: STATUS.caution },
};

export function StatusChip({ kind, word, size = "md" }: { kind: StatusKind; word: string; size?: "sm" | "md" }) {
  const l = STATUS_LOOK[kind];
  const sm = size === "sm";
  return (
    <Flex
      as="span"
      display="inline-flex"
      align="center"
      gap={sm ? "5px" : "7px"}
      px={sm ? "8px" : "12px"}
      h={sm ? "26px" : "34px"}
      borderRadius="full"
      bg={l.bg}
      color={l.fg}
      borderWidth="1.5px"
      borderStyle={kind === "unchecked" ? "dashed" : "solid"}
      style={{ borderColor: l.border }}
      fontSize={sm ? "13px" : "15px"}
      fontWeight="600"
      whiteSpace="nowrap"
      data-status={kind}
    >
      <l.Icon size={sm ? 15 : 18} aria-hidden strokeWidth={2.25} />
      {word}
    </Flex>
  );
}

// ---------------------------------------------------------------- readouts
export function Readout({ label, value, unit, sub, testId }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; testId?: string }) {
  return (
    <Box minW={0}>
      <Text fontSize="14px" color="inkMuted" fontWeight="500" lineHeight="1.3">
        {label}
      </Text>
      <Flex align="baseline" gap={unit === "°" ? "2px" : "6px"} mt="2px" data-testid={testId}>
        <Text as="span" className="num" fontSize="30px">
          {value}
        </Text>
        {unit && (
          <Text as="span" fontSize="16px" color="inkMuted" fontWeight="500">
            {unit}
          </Text>
        )}
      </Flex>
      {sub && (
        <Text fontSize="14px" color="inkMuted" mt="2px" lineHeight="1.35">
          {sub}
        </Text>
      )}
    </Box>
  );
}

/** A two-state reading: a filled dot for the active state, a hollow ring for the rest state, always with the word. */
export function StateReadout({ label, active, activeWord, restWord, sub, testId }: { label: string; active: boolean | null; activeWord: string; restWord: string; sub?: ReactNode; testId?: string }) {
  const Icon = active ? CircleDot : Circle;
  return (
    <Box minW={0}>
      <Text fontSize="14px" color="inkMuted" fontWeight="500">
        {label}
      </Text>
      <Flex align="center" gap="8px" mt="2px" data-testid={testId} data-active={active === null ? "unknown" : String(active)}>
        {active !== null && <Icon size={24} aria-hidden strokeWidth={active ? 2.5 : 2} fill={active ? "currentColor" : "none"} fillOpacity={active ? 0.25 : 0} />}
        <Text as="span" className="wide" fontSize="26px" fontWeight={active ? 600 : 400} color="strong" lineHeight="1.1">
          {active === null ? "–" : active ? activeWord : restWord}
        </Text>
      </Flex>
      {sub && (
        <Text fontSize="14px" color="inkMuted" mt="2px">
          {sub}
        </Text>
      )}
    </Box>
  );
}

export const fmt = (v: number | undefined | null, digits = 1) => (v === undefined || v === null || !Number.isFinite(v) ? "–" : (Object.is(Math.round(v * 10 ** digits) / 10 ** digits, -0) ? 0 : v).toFixed(digits));

// ---------------------------------------------------------------- result line
export function ResultLine({ id }: { id: CardId }) {
  const r = useSession((s) => s.results[id]);
  if (!r) return null;
  return (
    <Flex
      role="status"
      aria-live="polite"
      align="flex-start"
      gap="8px"
      fontSize="15px"
      lineHeight="1.4"
      color="ink"
      bg="raised"
      borderRadius="8px"
      px="10px"
      py="7px"
      data-testid={`result-${id}`}
      data-tone={r.tone}
    >
      <Box flexShrink={0} mt="1px">
        {r.tone === "busy" ? (
          <Spinner size="sm" color="ink" />
        ) : r.tone === "error" ? (
          <OctagonX size={18} aria-hidden color={STATUS.fault} fill={STATUS.fault} stroke="#FFFFFF" />
        ) : r.tone === "done" ? (
          <CircleCheck size={18} aria-hidden />
        ) : (
          <CircleDot size={18} aria-hidden />
        )}
      </Box>
      <Text as="span">
        <Text as="span" srOnly>
          {r.tone === "error" ? "Problem: " : r.tone === "busy" ? "Running: " : ""}
        </Text>
        {r.text}
      </Text>
    </Flex>
  );
}

// ---------------------------------------------------------------- step sizes
export function StepSizes<T extends number>({ label, value, options, unit, onChange }: { label: string; value: T; options: readonly T[]; unit: string; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <Box>
      <Text id={id} fontSize="14px" color="inkMuted" fontWeight="500" mb="4px">
        {label}
      </Text>
      <SegmentGroup.Root size="md" value={String(value)} onValueChange={(e) => e.value && onChange(Number(e.value) as T)} aria-labelledby={id}>
        <SegmentGroup.Indicator />
        <SegmentGroup.Items items={options.map((o) => ({ value: String(o), label: unit === "°" ? `${o}°` : `${o} ${unit}` }))} fontSize="15px" px="14px" />
      </SegmentGroup.Root>
    </Box>
  );
}

/** A labelled block of buttons. */
export function ActionRow({ children }: { children: ReactNode }) {
  return (
    <Flex gap="8px" wrap="wrap">
      {children}
    </Flex>
  );
}

export function ActionButton({ children, onClick, disabled, primary, testId, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean; testId?: string; title?: string }) {
  const busy = useSession((s) => s.running !== null);
  const open = useSession((s) => s.link === "open");
  return (
    <Button
      size="md"
      fontSize="15px"
      variant={primary ? "solid" : "outline"}
      bg={primary ? "ink" : "surface"}
      color={primary ? "onInk" : "ink"}
      borderColor="edge"
      _hover={{ bg: primary ? "inkMuted" : "raised" }}
      onClick={onClick}
      disabled={disabled || busy || !open}
      data-testid={testId}
      title={title}
      gap="6px"
    >
      {children}
    </Button>
  );
}

// ---------------------------------------------------------------- verdicts
const VERDICT_KIND: Record<Verdict, StatusKind> = { ok: "ok", reversed: "reversed", dead: "dead", stopped: "attention" };

export function VerdictPicker({ id, readings, reason }: { id: CardId; readings?: () => Record<string, Reading>; reason?: () => string | undefined }) {
  const def = cardDef(id);
  const c = useFindings((s) => s.cards[id]);
  const setVerdict = useFindings((s) => s.setVerdict);
  const labelId = useId();
  const options = (Object.keys(def.verdicts) as Verdict[]).filter((v) => def.verdicts[v]);
  const waiting = c.retest !== null;
  return (
    <Box>
      <Text id={labelId} fontSize="14px" color="inkMuted" fontWeight="500" mb="6px">
        What happened?
      </Text>
      <Flex role="radiogroup" aria-labelledby={labelId} direction="column" gap="6px">
        {options.map((v) => {
          const kind = VERDICT_KIND[v];
          const l = STATUS_LOOK[kind];
          const on = c.verdict === v;
          const locked = v === "ok" && waiting && !c.testedSinceFix;
          return (
            <Button
              key={v}
              role="radio"
              aria-checked={on}
              size="md"
              justifyContent="flex-start"
              gap="8px"
              fontSize="15px"
              fontWeight={on ? 650 : 500}
              variant="outline"
              bg={on ? l.bg : "surface"}
              color={on ? l.fg : "ink"}
              borderColor={on ? l.border : "edge"}
              borderWidth={on ? "2px" : "1px"}
              _hover={on ? {} : { bg: "raised" }}
              disabled={locked}
              onClick={() => {
                const s = useSession.getState();
                const live = snapshot(id, { io: s.io, hello: s.hello, cfg: s.cfg });
                setVerdict(id, on ? null : v, { readings: { ...live, ...(readings?.() ?? {}) }, reason: v === "stopped" ? reason?.() : undefined });
              }}
              data-testid={`verdict-${id}-${v}`}
            >
              <l.Icon size={18} aria-hidden strokeWidth={2.25} />
              {def.verdicts[v]}
            </Button>
          );
        })}
      </Flex>
      {waiting && !c.testedSinceFix && (
        <Text fontSize="14px" color="inkMuted" mt="6px">
          Test the card again first; then “{def.verdicts.ok}” becomes available.
        </Text>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------- fix panel
export function FixPanel({ id }: { id: CardId }) {
  const def = cardDef(id);
  const c = useFindings((s) => s.cards[id]);
  const cfg = useSession((s) => s.cfg);
  const open = useSession((s) => s.link === "open");
  const running = useSession((s) => s.running);
  if (!def.fix) return null;
  const key = `invert.${def.fix.key}` as ConfigKey;
  const cur = cfg ? cfg.invert[def.fix.key] : null;

  if (c.retest) {
    return (
      <Box borderRadius="10px" borderWidth="1.5px" style={{ borderColor: STATUS.notice }} bg="raised" px="12px" py="10px" data-testid={`retest-${id}`}>
        <Flex gap="8px" align="flex-start">
          <RotateCcw size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
          <Box fontSize="15px" lineHeight="1.4">
            <Text fontWeight="600">Fix saved on the board: {key} is {c.retest.value ? "on" : "off"}.</Text>
            <Text color="inkMuted" mt="2px">
              Test the card again, then give a new verdict.
              {(def.fix.key === "advDir" || def.fix.key === "rotDir") && " The travel count was re-read with the new direction, so it may change sign."}
            </Text>
          </Box>
        </Flex>
      </Box>
    );
  }
  if (c.verdict !== "reversed") return null;

  const apply = async () => {
    const s = useSession.getState();
    const board = s.board;
    if (!board) return;
    useSession.setState({ running: id });
    s.setResult(id, "busy", `Saving ${key} on the board…`);
    try {
      const now = s.cfg ?? (await getConfig(board)).cfg;
      const value = !now.invert[def.fix!.key];
      const saved = await applyFlag(board, key, value);
      useSession.getState().setCfg(saved, true);
      useFindings.getState().fixApplied(id, { key: def.fix!.key, value, at: new Date().toISOString() });
      useSession.getState().setResult(id, "done", `Fix saved: ${key} is now ${value ? "on" : "off"}. Test again.`);
    } catch (e) {
      useSession.getState().setResult(id, "error", `The fix was not saved. ${explain(e)}`);
    } finally {
      if (useSession.getState().running === id) useSession.setState({ running: null });
    }
  };

  return (
    <Box borderRadius="10px" borderWidth="1.5px" style={{ borderColor: STATUS.caution }} bg="raised" px="12px" py="10px" data-testid={`fix-${id}`}>
      <Flex gap="8px" align="flex-start">
        <Wrench size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
        <Box fontSize="15px" lineHeight="1.4" flex="1">
          <Text fontWeight="600">Fix in software: {def.fix.what.charAt(0).toLowerCase() + def.fix.what.slice(1)}.</Text>
          <Text color="inkMuted" mt="2px">
            Sets <code>{key}</code> to {cur === null ? "the other value" : cur ? "off" : "on"} and saves it on the board. Scans use it too.
          </Text>
          <Button mt="8px" size="sm" fontSize="15px" bg="ink" color="onInk" _hover={{ bg: "inkMuted" }} onClick={apply} disabled={!open || running !== null} data-testid={`apply-fix-${id}`}>
            Apply fix
          </Button>
          <Text color="inkMuted" mt="8px" fontSize="13px">
            {def.fix.wiring}
          </Text>
        </Box>
      </Flex>
    </Box>
  );
}

// ---------------------------------------------------------------- note
export function NoteField({ id }: { id: CardId }) {
  const note = useFindings((s) => s.cards[id].note);
  const setNote = useFindings((s) => s.setNote);
  return (
    <Field.Root>
      <Field.Label fontSize="14px" color="inkMuted" fontWeight="500">
        Note
      </Field.Label>
      <Textarea
        value={note}
        onChange={(e) => setNote(id, e.target.value)}
        placeholder="What you saw, what you changed"
        autoresize
        rows={2}
        fontSize="15px"
        bg="surface"
        borderColor="edge"
        color="ink"
        _placeholder={{ color: "inkMuted" }}
        data-testid={`note-${id}`}
      />
    </Field.Root>
  );
}

// ---------------------------------------------------------------- frame
export function CardFrame({
  id,
  actions,
  readout,
  verdict,
  wide,
  suggest,
  reason,
}: {
  id: CardId;
  /** A hint from what the page saw, above the verdict buttons. */
  suggest?: ReactNode;
  /** Card 11: the reason saved with a "stopped" verdict. */
  reason?: () => string | undefined;
  actions: ReactNode;
  readout?: ReactNode;
  /** Replaces the verdict column (card 2). */
  verdict?: ReactNode;
  /** One full-width body instead of three columns (card 2). */
  wide?: boolean;
}) {
  const def = cardDef(id);
  const c = useFindings((s) => s.cards[id]);
  const meter = useFindings((s) => s.meter);
  const st = statusOf(id, c, meter);
  const titleId = `card-${id}-title`;
  return (
    <Box
      as="section"
      id={`card-${id}`}
      aria-labelledby={titleId}
      bg="surface"
      borderWidth="1px"
      borderColor="line"
      boxShadow="card"
      borderRadius="card"
      px="22px"
      py="18px"
      scrollMarginTop="88px"
      data-testid={`card-${id}`}
      data-status={st.kind}
    >
      <Flex align="flex-start" gap="14px" justify="space-between" wrap="wrap">
        <Flex gap="14px" align="flex-start" minW={0} flex="1">
          <Text as="span" className="wide" fontSize="22px" fontWeight="300" color="inkMuted" lineHeight="1.2" minW="28px" aria-hidden>
            {def.n}
          </Text>
          <Box minW={0}>
            <Text as="h2" id={titleId} fontSize="22px" fontWeight="650" lineHeight="1.2" color="strong">
              <Text as="span" srOnly>
                {def.n}.{" "}
              </Text>
              {def.title}
            </Text>
            <Text fontSize="14px" color="inkMuted" mt="3px">
              {def.parts}
            </Text>
          </Box>
        </Flex>
        <StatusChip kind={st.kind} word={st.word} />
      </Flex>
      <Text fontSize="16px" lineHeight="1.45" mt="10px" maxW="80ch" color="ink">
        {def.how}
      </Text>
      {wide ? (
        <Box mt="14px">{actions}</Box>
      ) : (
        <Grid mt="16px" gap="22px" templateColumns={{ base: "1fr", lg: "minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 0.95fr)" }} alignItems="start">
          <Flex direction="column" gap="12px" minW={0}>
            {actions}
            <ResultLine id={id} />
          </Flex>
          <Flex direction="column" gap="14px" minW={0} borderLeftWidth={{ base: 0, lg: "1px" }} borderColor="line" pl={{ base: 0, lg: "22px" }}>
            {readout}
          </Flex>
          <Flex direction="column" gap="12px" minW={0} borderLeftWidth={{ base: 0, lg: "1px" }} borderColor="line" pl={{ base: 0, lg: "22px" }}>
            {suggest}
            {verdict ?? (
              <>
                <VerdictPicker id={id} reason={reason} />
                <FixPanel id={id} />
              </>
            )}
            <NoteField id={id} />
          </Flex>
        </Grid>
      )}
      {c.verdict === "dead" && DIAGNOSE[id] && <DiagnosePanel id={id} />}
    </Box>
  );
}

/** A hint the page can give from what it saw; the person still confirms with a verdict button. */
export function Suggestion({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <Flex gap="8px" align="flex-start" fontSize="15px" lineHeight="1.4" borderLeftWidth="3px" borderColor="edge" pl="10px" data-testid={testId}>
      <Text as="span">{children}</Text>
    </Flex>
  );
}
