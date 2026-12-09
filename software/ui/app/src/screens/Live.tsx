// Live scan: the demo screen. The bore fills the scene; key numbers sit on a scrim top-left; controls are one
// floating pill; the map and force curve live in the rail. Presenter mode (P) drops the rail, enlarges the
// numbers and insets the map over the scene.
import { useMemo, useState } from "react";
import { Box, Button, Flex, SegmentGroup, Text } from "@chakra-ui/react";
import { CircleCheck, Pause, Play, Presentation, RotateCcw, ScanLine } from "lucide-react";
import { PHASE_LABEL, fitCurve, fmt, pressesSaved, type ScreenId } from "@pm/core";
import { DEFAULT_RING, estimatesFor, ringEstimate, useApp, useLiveCells, useLiveCurves, useShallow } from "@pm/core/react";
import { Big, Brackets, Card, Count, Label, StatusChip, StopButton, useThetaFmt } from "../ui/hud";
import { MapPanel } from "../ui/MapPanel";
import { ForceChart, type Curve } from "../ui/ForceChart";
import { Rail, RailSlot, SceneLayer } from "../ui/chrome";
import { StartDialog } from "../ui/StartDialog";
import { usePrefs } from "../prefs";

const SPEEDS = ["1", "5", "20", "50"];
const INSET = { w: 640, h: 500 };

export function LiveScreen({ go }: { go: (s: ScreenId) => void }) {
  const presenter = usePrefs((p) => p.presenter);
  const phase = useApp((s) => s.scan.phase);
  const idle = phase === "idle";
  return (
    <>
      <SceneLayer>
        <Box position="absolute" top="20px" left="24px" maxW={presenter ? "900px" : "640px"} pointerEvents="auto">
          {idle ? <IdleCard go={go} /> : <NumberStrip big={presenter} go={go} />}
        </Box>
        {!presenter && <CameraToggle />}
        {presenter && <Brackets top="20px" right="24px" w="480px" h="270px" />}
        {presenter && (
          <Card position="absolute" right="24px" bottom="24px" w={`${INSET.w}px`} h={`${INSET.h}px`} display="flex" flexDirection="column" boxShadow="float" title={<span style={{ fontSize: 24 }}>Wall stiffness, relative to normal</span>}>
            <Box flex="1" minH={0}>
              <LiveMap fs={20} />
            </Box>
          </Card>
        )}
        {!idle && (
          <Flex position="absolute" left={0} right={presenter ? `${INSET.w + 48}px` : 0} bottom="24px" justify="center" pointerEvents="none">
            <ControlPill go={go} />
          </Flex>
        )}
      </SceneLayer>
      <RailSlot>
        <Rail screen="live" label="Live data">
          <Card flex="1.6" minH="400px" display="flex" flexDirection="column" title="Wall stiffness, relative to normal">
            <Box flex="1" minH={0}>
              <LiveMap fs={18} compact />
            </Box>
          </Card>
          <CurveCard />
        </Rail>
      </RailSlot>
    </>
  );
}

function LiveMap({ fs, compact }: { fs: number; compact?: boolean }) {
  const { region, findings, current, pending, phase } = useApp(
    useShallow((s) => ({ region: s.scan.config?.region, findings: s.scan.findings, current: s.scan.current, pending: s.scan.pending, phase: s.scan.phase })),
  );
  const setupRegion = useApp((s) => s.setup.region);
  const cells = useLiveCells();
  const pend = useMemo(() => pending.map((p) => ({ x: p.x, theta: p.theta })), [pending]);
  const moving = ["coarse", "refining", "raster", "paused"].includes(phase);
  return (
    <MapPanel
      cells={cells}
      region={region ?? setupRegion}
      findings={findings}
      probe={moving ? current : null}
      pending={pend}
      fs={fs}
      compact={compact}
      ariaLabel="Live unrolled stiffness map: axial position across, angle up; coarse cells are larger than fine cells; the ring marks the probe"
    />
  );
}

function NumberStrip({ big, go }: { big: boolean; go: (s: ScreenId) => void }) {
  const scan = useApp(
    useShallow((s) => ({
      phase: s.scan.phase,
      resumePhase: s.scan.resumePhase,
      done: s.scan.presses.length,
      planned: s.scan.planned,
      raster: s.scan.rasterEquivalent,
      elapsed: s.scan.elapsed_s,
      eta: s.scan.eta_s,
      mode: s.scan.config?.mode,
      error: s.scan.error,
      replayOf: s.scan.replayOf,
    })),
  );
  const speed = useApp((s) => s.settings.playbackSpeed);
  const ended = ["complete", "stopped", "error"].includes(scan.phase);
  const KEY = big ? "clamp(96px, 7.4vw, 140px)" : "clamp(72px, 5vw, 96px)";
  const NUM = big ? "clamp(48px, 3.4vw, 66px)" : "clamp(36px, 2.5vw, 48px)";
  const LBL = big ? "clamp(22px, 1.6vw, 30px)" : "clamp(20px, 1.25vw, 24px)";
  return (
    <Box bg="scrim" borderRadius="20px" px="24px" py="20px" css={{ backdropFilter: "blur(6px)" }}>
      <Big size={KEY}>
        <Count value={scan.done} />
        <Text as="span" color="inkMuted" fontSize="0.5em">
          {" "}/ {fmt.int(scan.planned)}
        </Text>
      </Big>
      <Label size={LBL} color="ink">
        presses{scan.replayOf ? `, replay at ${speed}×` : ""}
      </Label>
      <Box mt="14px">
        <PhaseLine phase={scan.phase} resumePhase={scan.resumePhase} size={big ? 34 : 28} />
      </Box>
      <Flex gap="32px" mt="16px" wrap="wrap">
        <Box>
          <Big size={NUM}>{fmt.min(scan.elapsed)}</Big>
          <Label size={LBL}>elapsed</Label>
        </Box>
        {!ended && (
          <Box>
            <Big size={NUM}>{fmt.min(scan.eta)}</Big>
            <Label size={LBL}>left</Label>
          </Box>
        )}
        {scan.mode === "adaptive" && (
          <Box>
            <Big size={NUM}>
              <Count value={pressesSaved(scan.planned, scan.raster)} />
            </Big>
            <Label size={LBL}>fewer than raster</Label>
          </Box>
        )}
      </Flex>
      <ProbeLine size={LBL} />
      {scan.phase === "error" && scan.error && (
        <Box mt="16px" maxW="560px">
          <Text fontSize={LBL} color="ink" lineHeight="1.35">
            {scan.error.msg}
          </Text>
          <Button mt="12px" size="lg" variant="solid" fontSize="20px" onClick={() => (useApp.getState().clearFault(), go("connect"))}>
            Clear fault and rehome
          </Button>
        </Box>
      )}
    </Box>
  );
}

/** Where the probe is now, in words (app-feel rule 9). */
function ProbeLine({ size }: { size: string }) {
  const x = useApp((s) => Math.round(s.status.x));
  const th = useApp((s) => Math.round(s.status.theta));
  const tf = useThetaFmt();
  return (
    <Text fontSize={size} color="inkMuted" mt="10px" lineHeight="1.25">
      probe at x {x} mm, θ {tf(th)}
    </Text>
  );
}

function PhaseLine({ phase, resumePhase, size }: { phase: string; resumePhase: string | null; size: number }) {
  if (phase === "paused")
    return (
      <Flex gap="12px" align="center" wrap="wrap">
        <StatusChip kind="notice" size={size - 6}>
          Paused
        </StatusChip>
        <Text fontSize={`${size - 8}px`} color="inkMuted">
          during {PHASE_LABEL[resumePhase ?? "coarse"].toLowerCase()}
        </Text>
      </Flex>
    );
  if (phase === "stopped")
    return (
      <StatusChip kind="caution" size={size - 6}>
        Stopped early
      </StatusChip>
    );
  if (phase === "error")
    return (
      <StatusChip kind="fault" size={size - 6}>
        Fault: scan halted
      </StatusChip>
    );
  const Icon = phase === "complete" ? CircleCheck : ScanLine;
  return (
    <Flex align="center" gap="10px" color="strong">
      <Icon size={size} strokeWidth={2} aria-hidden />
      <Text fontSize={`${size}px`} fontWeight="600" className="wide" lineHeight="1.1">
        {PHASE_LABEL[phase]}
      </Text>
    </Flex>
  );
}

function ControlPill({ go }: { go: (s: ScreenId) => void }) {
  const phase = useApp((s) => s.scan.phase);
  const speed = useApp((s) => s.settings.playbackSpeed);
  const presenter = usePrefs((p) => p.presenter);
  const a = useApp.getState();
  const running = ["coarse", "refining", "raster"].includes(phase);
  const ended = ["complete", "stopped", "error"].includes(phase);
  return (
    <Flex
      role="toolbar"
      aria-label="Scan controls"
      bg="surface"
      borderWidth="1px"
      borderColor={{ base: "line", _dark: "edge" }}
      borderRadius="full"
      boxShadow="float"
      px="10px"
      py="8px"
      gap="10px"
      align="center"
      pointerEvents="auto"
    >
      {(running || phase === "paused") &&
        (phase === "paused" ? (
          <Button size="xl" variant="solid" fontSize="22px" borderRadius="full" onClick={() => a.resume()} title="Resume (Space)">
            <Play aria-hidden /> Resume
          </Button>
        ) : (
          <Button size="xl" variant="subtle" fontSize="22px" borderRadius="full" onClick={() => a.pause()} title="Pause (Space)">
            <Pause aria-hidden /> Pause
          </Button>
        ))}
      {(running || phase === "paused") && (
        <Box borderRadius="full" overflow="hidden" css={{ "& button": { borderRadius: "999px", fontSize: "22px", height: "48px" } }}>
          <StopButton size="xl" label="Stop scan" />
        </Box>
      )}
      {ended && (
        <Button size="xl" variant="solid" fontSize="22px" borderRadius="full" onClick={() => go("results")}>
          <CircleCheck aria-hidden /> See results
        </Button>
      )}
      {ended && (
        <Button size="xl" variant="outline" fontSize="22px" borderRadius="full" onClick={() => (a.resetScan(), go("setup"))}>
          <RotateCcw aria-hidden /> New scan
        </Button>
      )}
      {!ended && (
        <Flex align="center" gap="8px" pl="6px">
          <Text as="span" fontSize="20px" color="inkMuted" id="spd">
            Speed
          </Text>
          <SegmentGroup.Root size="lg" value={String(speed)} onValueChange={(e) => e.value && a.setPlaybackSpeed(Number(e.value))} aria-labelledby="spd" borderRadius="full">
            <SegmentGroup.Indicator borderRadius="full" />
            <SegmentGroup.Items items={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))} fontSize="20px" px="12px" />
          </SegmentGroup.Root>
        </Flex>
      )}
      <Button
        size="xl"
        variant={presenter ? "solid" : "ghost"}
        fontSize="20px"
        borderRadius="full"
        aria-pressed={presenter}
        onClick={() => usePrefs.getState().setPresenter(!presenter)}
        title="Presenter mode (P)"
      >
        <Presentation aria-hidden /> Presenter
      </Button>
    </Flex>
  );
}

function CameraToggle() {
  const follow = usePrefs((p) => p.follow);
  const setFollow = usePrefs((p) => p.setFollow);
  return (
    <Box position="absolute" top="20px" right="24px" bg="surface" borderRadius="full" boxShadow="float" p="6px" pointerEvents="auto" borderWidth="1px" borderColor={{ base: "line", _dark: "edge" }}>
      <SegmentGroup.Root size="md" value={follow} onValueChange={(e) => e.value && setFollow(e.value as "follow" | "outside")} aria-label="Camera" borderRadius="full">
        <SegmentGroup.Indicator borderRadius="full" />
        <SegmentGroup.Items
          items={[
            { value: "follow", label: "Follow probe" },
            { value: "outside", label: "Outside view" },
          ]}
          fontSize="19px"
          px="14px"
        />
      </SegmentGroup.Root>
    </Box>
  );
}

function CurveCard() {
  const { current, recent } = useLiveCurves();
  const limits = useApp((s) => s.scan.config?.limits ?? s.settings.limits);
  const curves = useMemo<Curve[]>(() => {
    const past = recent.map((r) => ({ points: r.points, emphasis: "past" as const }));
    if (current.length > 1) return [...past, { points: current, emphasis: "current" }];
    if (past.length) return [...past.slice(0, -1), { points: past[past.length - 1].points, emphasis: "current" }];
    return [{ points: [], emphasis: "current" }];
  }, [current, recent]);
  // Live k once the press has passed its fit window (≥ 3 mm past contact), else the last finished press.
  const shown = curves[curves.length - 1].points;
  const fit = useMemo(() => {
    const deep = shown.length ? shown[shown.length - 1].p : 0;
    return deep >= 3 || current.length <= 1 ? fitCurve(shown) : null;
  }, [shown, current.length]);
  return (
    <Card
      flex="1"
      minH="280px"
      display="flex"
      flexDirection="column"
      title="Force–depth"
      aside={
        <Text fontSize="20px" color="ink" whiteSpace="nowrap" aria-live="off">
          {fit ? (
            <>
              k <b className="disp" style={{ fontSize: 28 }}>{fit.k.toFixed(2)}</b> N/mm
            </>
          ) : (
            <Text as="span" color="inkMuted">
              k after 3 mm
            </Text>
          )}
        </Text>
      }
    >
      <Flex gap="18px" fontSize="20px" color="inkMuted" align="center" mt="-6px" mb="4px" whiteSpace="nowrap">
        <Flex align="center" gap="6px">
          <Box w="22px" h="3px" bg="accent" borderRadius="2px" /> this press
        </Flex>
        <Flex align="center" gap="6px">
          <Box w="22px" h="2px" bg="inkMuted" opacity={0.5} borderRadius="2px" /> last 5
        </Flex>
        <Flex align="center" gap="6px">
          <Box w="22px" h="0" borderTop="2px dotted" borderColor="ink" /> fit
        </Flex>
      </Flex>
      <Box flex="1" minH={0}>
        <ForceChart curves={curves} limits={limits} fs={20} fit={fit} />
      </Box>
    </Card>
  );
}

function IdleCard({ go }: { go: (s: ScreenId) => void }) {
  const setup = useApp((s) => s.setup);
  const grid = useApp((s) => s.settings.grid);
  const limits = useApp((s) => s.settings.limits);
  const sourceKind = useApp((s) => s.sourceKind);
  const status = useApp((s) => s.status);
  const [confirm, setConfirm] = useState(false);
  const isRing = setup.preset === "ring";
  const est = isRing ? ringEstimate(setup.ring ?? DEFAULT_RING) : estimatesFor(setup.region, grid, sourceKind, limits)[setup.mode];
  const homed = status.homed.adv && status.homed.rot && status.homed.press;
  const connected = status.link === "connected";
  const a = useApp.getState();
  return (
    <Box bg="scrim" borderRadius="20px" px="24px" py="22px" css={{ backdropFilter: "blur(6px)" }}>
      <Big size="clamp(72px, 5vw, 96px)">Ready</Big>
      <Label size={22} color="ink">
        {isRing ? "Test ring" : `${setup.mode === "adaptive" ? "Adaptive" : "Raster"}, ${setup.preset === "full" ? "full tube" : "demo sector"}`}: about {fmt.int(est.presses)} presses, {fmt.minutes(est.minutes)}
      </Label>
      <Flex mt="18px" gap="12px" wrap="wrap" align="center">
        {!connected ? (
          <>
            <StatusChip kind="caution" size={22}>
              Not connected
            </StatusChip>
            <Button size="xl" fontSize="21px" variant="outline" onClick={() => go("connect")}>
              Go to Device
            </Button>
          </>
        ) : !homed ? (
          <>
            <StatusChip kind="caution" size={22}>
              Not homed
            </StatusChip>
            <Button size="xl" fontSize="21px" variant="outline" onClick={() => void a.home()}>
              Home all
            </Button>
          </>
        ) : (
          <Button size="xl" fontSize="23px" variant="solid" onClick={() => setConfirm(true)}>
            <Play aria-hidden /> Start scan
          </Button>
        )}
        <Button size="xl" fontSize="21px" variant="ghost" onClick={() => go("setup")}>
          Change setup
        </Button>
      </Flex>
      <StartDialog open={confirm} onOpenChange={setConfirm} onStart={() => void a.startScan()} />
    </Box>
  );
}
