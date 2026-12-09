// Scan setup: region on a small unrolled diagram, mode and limits, live estimates for both modes,
// optional ground truth. The primary Start sits in the rail footer; the scene shows the region outline.
import { useState, type KeyboardEvent } from "react";
import { Box, Button, Collapsible, Field, Flex, Grid, Input, NumberInput, SegmentGroup, Switch, Text } from "@chakra-ui/react";
import { ChevronDown, ChevronRight, CircleCheck, Play } from "lucide-react";
import { DEMO_REGION, FULL_REGION, POCKETS, fmt, type GroundTruth, type PocketContents, type Region, type ScreenId } from "@pm/core";
import { DEFAULT_RING, estimatesFor, ringEstimate, ringRegion, useApp, useShallow, type RingSetup } from "@pm/core/react";
import { Card, Count, Label, StatusChip } from "../ui/hud";
import { Rail, RailSlot } from "../ui/chrome";
import { StartDialog } from "../ui/StartDialog";
import { usePalette } from "../theme";

const FS = 18;
const CONTENTS: { value: PocketContents; label: string }[] = [
  { value: "hard", label: "Hard" },
  { value: "soft", label: "Soft" },
  { value: "normal", label: "Normal" },
  { value: "empty", label: "Empty" },
];
const MODE_TEXT = {
  adaptive: "Coarse pass first, then fine presses only around cells that stand out.",
  raster: "Fine grid everywhere. Slower; the reference to compare against.",
} as const;

export function SetupScreen({ go }: { go: (s: ScreenId) => void }) {
  return (
    <RailSlot>
      <Rail screen="setup" label="Scan setup" footer={<StartFooter go={go} />}>
        <RegionCard />
        <PlanCards />
        <TrialCard />
      </Rail>
    </RailSlot>
  );
}

function PlanCards() {
  const ring = useApp((s) => s.setup.preset === "ring");
  return ring ? (
    <RingCard />
  ) : (
    <>
      <ModeCard />
      <EstimateCard />
    </>
  );
}

// ---------- region ----------
function RegionCard() {
  const setup = useApp((s) => s.setup);
  const a = useApp.getState();
  const isFull = setup.preset === "full";
  const isRing = setup.preset === "ring";
  const r = setup.region;
  return (
    <Card title="Region" flexShrink={0}>
      <SegmentGroup.Root size="lg" w="100%" value={isFull ? "full" : isRing ? "ring" : "demo"} onValueChange={(e) => e.value && a.setPreset(e.value as "demo" | "full" | "ring")} aria-label="Region">
        <SegmentGroup.Indicator />
        <SegmentGroup.Items
          flex="1"
          justifyContent="center"
          fontSize={`${FS}px`}
          items={[
            { value: "ring", label: "Test ring" },
            { value: "demo", label: "Sector" },
            { value: "full", label: "Full tube" },
          ]}
        />
      </SegmentGroup.Root>
      {isRing ? (
        <Text mt="10px" fontSize={`${FS}px`} lineHeight="1.4">
          {ringText(setup.ring ?? DEFAULT_RING)}
        </Text>
      ) : (
      <Text mt="10px" fontSize={`${FS}px`} lineHeight="1.4">
        {r.th1 - r.th0}° × {r.x1 - r.x0} mm{" "}
        <Text as="span" color="inkMuted" whiteSpace="nowrap">
          (x {r.x0}–{r.x1} mm, θ {r.th0}–{r.th1}°)
        </Text>
      </Text>
      )}
      <Box mt="10px">
        <RegionDiagram region={r} ring={isRing ? (setup.ring ?? DEFAULT_RING) : undefined} onPick={(p) => a.setPreset(p)} />
      </Box>
    </Card>
  );
}

/** Small unrolled wall: 0–150 mm across × 0–360° up. Both presets are clickable and keyboard-operable; pockets numbered. */
function RegionDiagram({ region, ring, onPick }: { region: Region; ring?: RingSetup; onPick: (p: "demo" | "full") => void }) {
  const P = usePalette();
  const W = 400;
  const H = 270;
  const L = 52;
  const px = (x: number) => L + (x / 150) * (W - L - 18);
  const py = (th: number) => 12 + (1 - th / 360) * (H - 46);
  const rect = (r: Region) => ({
    x: px(r.x0),
    y: py(r.th1),
    width: px(r.x1) - px(r.x0),
    height: py(r.th0) - py(r.th1),
  });
  const isFull = !ring && region.th1 - region.th0 >= 359;
  const key = (p: "demo" | "full") => (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(p));
  const sel = (on: boolean) => ({
    fill: on ? P.accent : "transparent",
    fillOpacity: on ? 0.14 : 0,
    stroke: on ? P.ink : P.edge,
    strokeWidth: on ? 3 : 1.5,
    strokeDasharray: on ? undefined : "7 5",
  });
  const d = rect(DEMO_REGION);
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Unrolled tube wall: axial position 0 to 150 mm across, angle 0 to 360° up. Choose a region." style={{ display: "block" }}>
      <rect {...rect(FULL_REGION)} fill={P.raised} stroke="none" aria-hidden />
      <rect
        {...rect(FULL_REGION)}
        {...sel(isFull)}
        role="button"
        tabIndex={0}
        aria-pressed={isFull}
        aria-label="Full tube, 360° by 150 mm"
        onClick={() => onPick("full")}
        onKeyDown={key("full")}
        style={{ cursor: "pointer" }}
      />
      <rect
        {...d}
        {...sel(!isFull && !ring)}
        fill={!isFull && !ring ? P.accent : P.surface}
        fillOpacity={!isFull && !ring ? 0.24 : 0.5}
        role="button"
        tabIndex={0}
        aria-pressed={!isFull && !ring}
        aria-label="Demo sector, 90° by 60 mm"
        onClick={() => onPick("demo")}
        onKeyDown={key("demo")}
        style={{ cursor: "pointer" }}
      />
      {!ring && (
        <text x={d.x} y={d.y - 14} style={{ fontSize: 18, pointerEvents: "none" }} fontWeight={!isFull ? 650 : 500} fill={P.ink} aria-hidden>
          Demo sector
        </text>
      )}
      {POCKETS.map((p) => (
        <g key={p.id} aria-hidden style={{ pointerEvents: "none" }}>
          <circle cx={px(p.x)} cy={py(p.theta)} r={13} fill={P.surface} stroke={P.edge} strokeWidth={1.5} />
          <text x={px(p.x)} y={py(p.theta) + 6} textAnchor="middle" style={{ fontSize: 18, pointerEvents: "none" }} fill={P.ink} fontWeight="600">
            {p.id}
          </text>
        </g>
      ))}
      {ring &&
        Array.from({ length: Math.max(1, ring.rings) }, (_, k) => ring.x + k * ring.step).map((x, k) => (
          <g key={k} aria-hidden style={{ pointerEvents: "none" }}>
            <line x1={px(x)} x2={px(x)} y1={py(0)} y2={py(360)} stroke={P.ink} strokeWidth={3} />
            {Array.from({ length: Math.round(360 / ring.dth) }, (_, i) => (
              <rect key={i} x={px(x) - 6} y={py(i * ring.dth) - 6} width={12} height={12} fill={k === 0 ? P.ink : P.surface} stroke={P.ink} strokeWidth={2} />
            ))}
          </g>
        ))}
      {[0, 50, 100, 150].map((x, i) => (
        <text key={x} x={px(x)} y={H - 6} textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"} style={{ fontSize: 18, pointerEvents: "none" }} fill={P.inkMuted} aria-hidden>
          {x}
          {i === 3 ? " mm" : ""}
        </text>
      ))}
      {[0, 180, 360].map((t) => (
        <text key={t} x={L - 8} y={py(t) + 6} textAnchor="end" style={{ fontSize: 18, pointerEvents: "none" }} fill={P.inkMuted} aria-hidden>
          {t}°
        </text>
      ))}
    </svg>
  );
}

// ---------- mode, limits, grid ----------
function NumBox({ label, value, onChange, min, max, step = 1, w = "100%" }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; w?: string }) {
  return (
    <NumberInput.Root size="lg" w={w} value={String(value)} min={min} max={max} step={step} onValueChange={(e) => Number.isFinite(e.valueAsNumber) && onChange(e.valueAsNumber)}>
      <NumberInput.Control>
        <NumberInput.IncrementTrigger aria-label={`Increase ${label}`} />
        <NumberInput.DecrementTrigger aria-label={`Decrease ${label}`} />
      </NumberInput.Control>
      <NumberInput.Input fontSize="20px" aria-label={label} color="ink" />
    </NumberInput.Root>
  );
}

function ModeCard() {
  const { mode, limits, grid, adv } = useApp(
    useShallow((s) => ({
      mode: s.setup.mode,
      limits: s.settings.limits,
      grid: s.settings.grid,
      adv: s.ui.setupAdvanced,
    })),
  );
  const a = useApp.getState();
  const setGrid = (k: "coarse" | "fine", p: Partial<{ dx: number; dth: number }>) => a.setSettings({ grid: { ...grid, [k]: { ...grid[k], ...p } } });
  return (
    <Card title="Mode" flexShrink={0}>
      <SegmentGroup.Root size="lg" w="100%" value={mode} onValueChange={(e) => e.value && a.setSetup({ mode: e.value as "adaptive" | "raster" })} aria-label="Scan mode">
        <SegmentGroup.Indicator />
        <SegmentGroup.Items
          flex="1"
          justifyContent="center"
          fontSize={`${FS}px`}
          items={[
            { value: "adaptive", label: "Adaptive" },
            { value: "raster", label: "Raster" },
          ]}
        />
      </SegmentGroup.Root>
      <Text mt="10px" fontSize={`${FS}px`} lineHeight="1.4">
        {MODE_TEXT[mode]}
      </Text>

      <Text mt="18px" fontSize={`${FS}px`} fontWeight="600">
        Press limits
      </Text>
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="12px" mt="8px">
        <Field.Root>
          <Field.Label fontSize={`${FS}px`} color="inkMuted" fontWeight="500">
            Max depth, mm
          </Field.Label>
          <NumBox label="Max depth, mm" value={limits.maxDepth} min={0.5} max={6} step={0.5} onChange={(v) => a.setSettings({ limits: { ...limits, maxDepth: v } })} />
        </Field.Root>
        <Field.Root>
          <Field.Label fontSize={`${FS}px`} color="inkMuted" fontWeight="500">
            Max force, N
          </Field.Label>
          <NumBox label="Max force, nominal N" value={limits.maxForce} min={0.5} max={6} step={0.5} onChange={(v) => a.setSettings({ limits: { ...limits, maxForce: v } })} />
        </Field.Root>
      </Grid>
      <Text mt="8px" fontSize={`${FS}px`} color="inkMuted" lineHeight="1.4">
        Each press stops at whichever comes first.
      </Text>

      <Collapsible.Root open={adv} onOpenChange={(e) => a.setUi({ setupAdvanced: e.open })} mt="12px">
        <Collapsible.Trigger asChild>
          <Button variant="ghost" size="lg" px="8px" ml="-8px" fontSize={`${FS}px`} color="ink">
            {adv ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} Advanced: grid steps
          </Button>
        </Collapsible.Trigger>
        {!adv && (
          <Text fontSize={`${FS}px`} color="inkMuted" lineHeight="1.4">
            Coarse {grid.coarse.dth}° × {grid.coarse.dx} mm, fine {grid.fine.dth}° × {grid.fine.dx} mm
          </Text>
        )}
        <Collapsible.Content>
          <Grid templateColumns="auto minmax(0, 1fr) minmax(0, 1fr)" columnGap="12px" rowGap="10px" alignItems="center" mt="8px" fontSize={`${FS}px`}>
            <span />
            <Text color="inkMuted">Axial, mm</Text>
            <Text color="inkMuted">Angle, °</Text>
            <Text>Coarse</Text>
            <NumBox label="Coarse step, axial, mm" value={grid.coarse.dx} min={2} max={30} onChange={(v) => setGrid("coarse", { dx: v })} />
            <NumBox label="Coarse step, angle, degrees" value={grid.coarse.dth} min={2} max={60} onChange={(v) => setGrid("coarse", { dth: v })} />
            <Text>Fine</Text>
            <NumBox label="Fine step, axial, mm" value={grid.fine.dx} min={1} max={15} onChange={(v) => setGrid("fine", { dx: v })} />
            <NumBox label="Fine step, angle, degrees" value={grid.fine.dth} min={1} max={30} onChange={(v) => setGrid("fine", { dth: v })} />
          </Grid>
        </Collapsible.Content>
      </Collapsible.Root>
    </Card>
  );
}

// ---------- estimate ----------
function EstimateCard() {
  const { setup, settings, sourceKind } = useApp(
    useShallow((s) => ({
      setup: s.setup,
      settings: s.settings,
      sourceKind: s.sourceKind,
    })),
  );
  const est = estimatesFor(setup.region, settings.grid, sourceKind, settings.limits);
  const ratio = est.raster.presses / Math.max(1, est.adaptive.presses);
  const note = est[setup.mode].note;
  return (
    <Card title="Estimate" flexShrink={0}>
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="10px">
        {(["adaptive", "raster"] as const).map((m) => {
          const on = setup.mode === m;
          return (
            <Box key={m} p={on ? "12px" : "14px"} borderRadius="ctl" borderWidth={on ? "3px" : "1px"} borderColor={on ? "ink" : "edge"} bg={on ? "raised" : "transparent"} minW={0}>
              <Text fontSize={`${FS + 1}px`} fontWeight={on ? "650" : "500"}>
                {m === "adaptive" ? "Adaptive" : "Raster"}
              </Text>
              <Box className="disp" fontSize="clamp(36px, 2.5vw, 48px)" mt="10px" color={on ? "strong" : "ink"}>
                <Count value={est[m].presses} />
              </Box>
              <Label size={FS}>presses</Label>
              <Box className="disp" fontSize="32px" mt="12px" color={on ? "strong" : "ink"} whiteSpace="nowrap">
                {fmt.minutes(est[m].minutes)}
              </Box>
              <Label size={FS}>scan time</Label>
              {on ? (
                <Flex align="center" gap="6px" mt="12px" h="40px" fontSize={`${FS}px`} fontWeight="650">
                  <CircleCheck size={20} aria-hidden /> Selected
                </Flex>
              ) : (
                <Button mt="12px" size="md" h="40px" w="100%" px="4px" variant="outline" fontSize={`${FS}px`} aria-label={`Choose ${m}`} onClick={() => useApp.getState().setSetup({ mode: m })}>
                  Choose
                </Button>
              )}
            </Box>
          );
        })}
      </Grid>
      <Text fontSize="20px" mt="12px" lineHeight="1.4">
        Adaptive plans about{" "}
        <Text as="span" fontWeight="700">
          {ratio.toFixed(1)}×
        </Text>{" "}
        fewer presses than raster here.
      </Text>
      {note && (
        <Text fontSize={`${FS}px`} color="inkMuted" mt="4px" lineHeight="1.4">
          {setup.mode === "adaptive" ? "Adaptive" : "Raster"} estimate: {note}.
        </Text>
      )}
    </Card>
  );
}

// ---------- test ring ----------
function ringText(r: RingSetup) {
  const n = Math.round(360 / r.dth);
  return r.rings <= 1
    ? `One full turn at x = ${r.x} mm, ${n} presses ${r.dth}° apart.`
    : `${r.rings} full turns, ${n} presses each ${r.dth}° apart: x = ${r.x} mm, then advance ${r.step} mm for the next ring.`;
}

function RingCard() {
  const ring = useApp((s) => s.setup.ring ?? DEFAULT_RING);
  const a = useApp.getState();
  const set = (p: Partial<RingSetup>) => a.setSetup({ ring: { ...ring, ...p } });
  const field = (label: string, key: keyof RingSetup, min: number, max: number, step: number) => (
    <Field.Root key={key}>
      <Field.Label fontSize={`${FS}px`} color="inkMuted" fontWeight="500">
        {label}
      </Field.Label>
      <NumBox label={label} value={ring[key]} min={min} max={max} step={step} onChange={(v) => set({ [key]: v } as Partial<RingSetup>)} />
    </Field.Root>
  );
  const est = ringEstimate(ring);
  const end = ringRegion(ring).x1;
  return (
    <Card title="Test ring" flexShrink={0}>
      <Text fontSize={`${FS}px`} lineHeight="1.4">
        At each point: rotate, tare, push, retract. A new ring advances, turns back through 0°, tares again and carries on.
      </Text>
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="12px" mt="12px">
        {field("Ring at x, mm", "x", 0, 150, 5)}
        {field("Rings", "rings", 1, 5, 1)}
        {field("Advance between, mm", "step", 2, 30, 1)}
        {field("Angle step, °", "dth", 10, 90, 5)}
      </Grid>
      {end > 150 && (
        <Text mt="8px" fontSize={`${FS}px`} color="strong" fontWeight="600">
          The last ring would be at {end} mm, past the 150 mm travel.
        </Text>
      )}
      <Text mt="18px" fontSize={`${FS}px`} fontWeight="600">
        Press
      </Text>
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="12px" mt="8px">
        {field("Stop force, counts", "forceCounts", 1000, 2000000, 1000)}
        {field("Past contact, mm", "depthMm", 0.5, 6, 0.5)}
      </Grid>
      <Text mt="8px" fontSize={`${FS}px`} color="inkMuted" lineHeight="1.4">
        Load-cell counts from tare, as the bench page shows them. The push stops at whichever comes first, then the tip goes back to where it started, never below its power-up position.
      </Text>
      <Text mt="18px" fontSize={`${FS}px`} fontWeight="600">
        Speed
      </Text>
      <Grid templateColumns="repeat(3, minmax(0, 1fr))" gap="12px" mt="8px">
        {field("Rotate, °/s", "rotSpeed", 3, 45, 1)}
        {field("Advance, mm/s", "advSpeed", 0.5, 6, 0.5)}
        {field("Servo, µs", "servoUs", 20, 400, 10)}
      </Grid>
      <Flex gap="36px" mt="16px" wrap="wrap">
        <div>
          <Box className="disp" fontSize="clamp(36px, 2.5vw, 48px)" color="strong">
            <Count value={est.presses} />
          </Box>
          <Label size={FS}>presses</Label>
        </div>
        <div>
          <Box className="disp" fontSize="32px" mt="12px" color="strong" whiteSpace="nowrap">
            {fmt.minutes(est.minutes)}
          </Box>
          <Label size={FS}>about, at these speeds</Label>
        </div>
      </Flex>
    </Card>
  );
}

// ---------- validation trial ----------
function TrialCard() {
  const { setup, simContents } = useApp(
    useShallow((s) => ({
      setup: s.setup,
      simContents: s.settings.simContents,
    })),
  );
  const a = useApp.getState();
  const gt = setup.groundTruth;
  return (
    <Card title="Validation trial" flexShrink={0}>
      <Switch.Root size="lg" checked={!!gt} onCheckedChange={(e) => a.setSetup({ groundTruth: e.checked ? { ...simContents } : null })} alignItems="flex-start" gap="12px">
        <Switch.HiddenInput />
        <Switch.Control mt="2px" bg={gt ? "ink" : "raisedHi"} borderWidth="1px" borderColor="edge">
          <Switch.Thumb bg={gt ? "onInk" : "ink"} />
        </Switch.Control>
        <Switch.Label fontSize={`${FS + 1}px`} fontWeight="500" color="ink" lineHeight="1.3">
          Record what is in each pocket
          <Text as="span" display="block" color="inkMuted" fontSize={`${FS}px`} fontWeight="400" mt="2px">
            Optional. Can also be entered after the run.
          </Text>
        </Switch.Label>
      </Switch.Root>

      {gt && (
        <Flex direction="column" gap="8px" mt="14px">
          {POCKETS.map((p) => (
            <Flex key={p.id} align="center" gap="8px">
              <Flex
                id={`pk-${p.id}`}
                flexShrink={0}
                w="30px"
                h="30px"
                borderRadius="full"
                borderWidth="1.5px"
                borderColor="edge"
                bg="surface"
                align="center"
                justify="center"
                fontSize={`${FS}px`}
                fontWeight="650"
                aria-label={`Pocket ${p.id}`}
                role="img"
              >
                {p.id}
              </Flex>
              <SegmentGroup.Root
                size="md"
                flex="1"
                minW={0}
                value={gt[p.id]}
                onValueChange={(e) =>
                  e.value &&
                  a.setSetup({
                    groundTruth: {
                      ...gt,
                      [p.id]: e.value as PocketContents,
                    } as GroundTruth,
                  })
                }
                aria-labelledby={`pk-${p.id}`}
              >
                <SegmentGroup.Indicator />
                <SegmentGroup.Items flex="1" justifyContent="center" px="2px" minW={0} items={CONTENTS} fontSize={`${FS}px`} />
              </SegmentGroup.Root>
            </Flex>
          ))}
        </Flex>
      )}

      <Field.Root mt="16px">
        <Field.Label fontSize={`${FS}px`} color="inkMuted" fontWeight="500">
          Run name
        </Field.Label>
        <Input
          size="lg"
          fontSize="20px"
          color="ink"
          value={setup.name}
          placeholder="e.g. Trial 14"
          autoComplete="off"
          onChange={(e) => a.setSetup({ name: e.target.value })}
          css={{
            "&::placeholder": { color: "var(--chakra-colors-ink-muted)" },
          }}
        />
      </Field.Root>
    </Card>
  );
}

// ---------- footer: primary start, or what is missing ----------
function StartFooter({ go }: { go: (s: ScreenId) => void }) {
  const { status, mode, setup, settings, sourceKind } = useApp(
    useShallow((s) => ({
      status: s.status,
      mode: s.setup.mode,
      setup: s.setup,
      settings: s.settings,
      sourceKind: s.sourceKind,
    })),
  );
  const [confirm, setConfirm] = useState(false);
  const fault = status.link === "error" || status.state === "error";
  const connected = status.link === "connected";
  const homed = status.homed.adv && status.homed.rot && status.homed.press;
  const ready = connected && homed && !fault;
  const isRing = setup.preset === "ring";
  const est = isRing ? ringEstimate(setup.ring ?? DEFAULT_RING) : estimatesFor(setup.region, settings.grid, sourceKind, settings.limits)[mode];

  if (!ready)
    return (
      <Flex align="center" justify="space-between" gap="12px" wrap="wrap">
        <StatusChip kind={fault ? "fault" : "caution"} size={20}>
          {fault ? "Fault" : !connected ? "Not connected" : "Not homed"}
        </StatusChip>
        <Button size="xl" fontSize="20px" variant="solid" onClick={() => go("connect")}>
          Go to Device
        </Button>
      </Flex>
    );

  return (
    <>
      <Button size="2xl" w="100%" fontSize="24px" variant="solid" onClick={() => setConfirm(true)}>
        <Play aria-hidden /> {isRing ? "Start test ring" : `Start ${mode} scan`}
      </Button>
      <Text mt="8px" fontSize={`${FS}px`} color="inkMuted" textAlign="center">
        About {fmt.int(est.presses)} presses, {fmt.minutes(est.minutes)}
      </Text>
      <StartDialog
        open={confirm}
        onOpenChange={setConfirm}
        onStart={() => {
          go("live");
          void useApp.getState().startScan();
        }}
      />
    </>
  );
}
