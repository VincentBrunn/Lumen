// Trials and validation: saved runs, detection table, calibration / repeatability, step-loss log.
// A centred column of cards over the dimmed scene (no rail).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Box, Button, Dialog, Flex, Grid, Portal, Table, Tabs, Text, VisuallyHidden } from "@chakra-ui/react";
import { Crosshair, FolderOpen, Gauge, Play, Ruler, ScanLine, Target, Trash2 } from "lucide-react";
import uPlot from "uplot";
import { calibStats, detection, detectionSummary, fmt, type Run, type ScreenId } from "@pm/core";
import { useApp, useShallow } from "@pm/core/react";
import { Big, Card, Empty, Label } from "../ui/hud";
import { NumField } from "../ui/fields";
import { notify } from "../ui/chrome";
import { FONT, usePalette } from "../theme";

const TABLE_CSS = {
  "& td, & th": { fontSize: "19px", borderColor: "var(--chakra-colors-line)", py: "10px", px: "12px" },
  "& th": { fontWeight: "600", verticalAlign: "bottom" },
  "& tr": { background: "transparent" },
};
const GT_SHORT: Record<string, string> = { hard: "H", soft: "S", normal: "N", empty: "E" };
type TabId = "runs" | "detection" | "calibration" | "steploss";
const TABS: [TabId, string][] = [
  ["runs", "Saved runs"],
  ["detection", "Detection"],
  ["calibration", "Calibration and repeatability"],
  ["steploss", "Step-loss log"],
];

export function TrialsScreen({ go }: { go: (s: ScreenId) => void }) {
  const tab = useApp((s) => s.ui.trialsTab);
  const a = useApp.getState();
  return (
    <Box position="absolute" inset="24px" pointerEvents="none">
      <Card maxW="1600px" mx="auto" h="100%" display="flex" flexDirection="column" p="0" overflow="hidden">
        <Tabs.Root value={tab} onValueChange={(e) => a.setUi({ trialsTab: e.value as TabId })} variant="line" display="flex" flexDirection="column" flex="1" minH={0}>
          <Tabs.List borderColor="line" px="20px" pt="8px" gap="8px">
            {TABS.map(([v, l]) => (
              <Tabs.Trigger key={v} value={v} fontSize="20px" h="56px" px="14px" color="inkMuted" fontWeight="500" _selected={{ color: "strong", fontWeight: "650" }} _hover={{ color: "ink" }}>
                {l}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {TABS.map(([v]) => (
            <Tabs.Content key={v} value={v} flex="1" minH={0} overflowY="auto" px="24px" pt="20px" pb="24px">
              {v === "runs" && <RunsTab go={go} />}
              {v === "detection" && <DetectionTab go={go} />}
              {v === "calibration" && <CalibrationTab go={go} />}
              {v === "steploss" && <StepLossTab go={go} />}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </Card>
    </Box>
  );
}

const scans = (runs: Run[]) => runs.filter((r) => r.mode !== "calib");
const modeName = (r: Run) => (r.mode === "adaptive" ? "Adaptive" : "Raster");
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const signed = (v: number, d = 2) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`;

/** No-runs empty state shared by the tabs that list scans. */
function NoScans({ go, text }: { go: (s: ScreenId) => void; text: ReactNode }) {
  const a = useApp.getState();
  return (
    <Empty icon={ScanLine} text={text}>
      <Button size="lg" fontSize="19px" variant="solid" onClick={() => go("setup")}>
        <ScanLine aria-hidden /> Set up a scan
      </Button>
      <Button size="lg" fontSize="19px" variant="outline" onClick={() => a.setSettings({ demoTrials: true })}>
        Load 13 simulated trials
      </Button>
    </Empty>
  );
}

function Tile({ value, label, title, big = 48 }: { value: ReactNode; label: ReactNode; title?: ReactNode; big?: number }) {
  return (
    <Box p="16px" borderRadius="ctl" bg="raised" minW={0}>
      {title && (
        <Label size={20} color="ink">
          {title}
        </Label>
      )}
      <Box mt={title ? "6px" : 0} mb="6px">
        <Big size={big}>{value}</Big>
      </Box>
      <Label size={18}>{label}</Label>
    </Box>
  );
}

/** Button text shown on wide screens only (≥ 1536 px); the button keeps its aria-label and title. */
function Wide({ children }: { children: ReactNode }) {
  return (
    <Box as="span" display={{ base: "none", "2xl": "inline" }}>
      {children}
    </Box>
  );
}

function Th({ children, end, nowrap }: { children?: ReactNode; end?: boolean; nowrap?: boolean }) {
  return (
    <Table.ColumnHeader color="inkMuted" textAlign={end ? "end" : undefined} whiteSpace={nowrap ? "nowrap" : undefined}>
      {children}
    </Table.ColumnHeader>
  );
}

// ---------- Saved runs ----------
function RunsTab({ go }: { go: (s: ScreenId) => void }) {
  const { runs, savedIds } = useApp(useShallow((s) => ({ runs: s.runs, savedIds: s.savedIds })));
  const a = useApp.getState();
  const [del, setDel] = useState<Run | null>(null);
  const list = scans(runs);
  if (!list.length) return <NoScans go={go} text="No saved runs yet. Scans you save on Results appear here." />;
  return (
    <>
      <Table.Root size="md" css={TABLE_CSS} bg="transparent">
        <Table.Header>
          <Table.Row>
            <Th>Run</Th>
            <Th>Mode</Th>
            <Th>Date</Th>
            <Th end>Presses</Th>
            <Th end>Time</Th>
            <Th>Findings</Th>
            <Th nowrap>Pockets 1–5</Th>
            <Th>Ended</Th>
            <Th>
              <VisuallyHidden>Actions</VisuallyHidden>
            </Th>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {list.map((r) => {
            const st = r.findings.filter((f) => f.cls === "stiffer").length;
            const saved = savedIds.includes(r.id);
            return (
              <Table.Row key={r.id}>
                <Table.Cell whiteSpace="nowrap">
                  <Text fontWeight="600">{r.name}</Text>
                  {!saved && (
                    <Text fontSize="18px" color="inkMuted">
                      simulated trial
                    </Text>
                  )}
                </Table.Cell>
                <Table.Cell>{modeName(r)}</Table.Cell>
                <Table.Cell whiteSpace="nowrap">{fmt.date(r.startedAt)}</Table.Cell>
                <Table.Cell textAlign="end">{fmt.int(r.presses.length)}</Table.Cell>
                <Table.Cell textAlign="end" whiteSpace="nowrap">
                  {fmt.minutes(r.duration_s / 60)}
                </Table.Cell>
                <Table.Cell whiteSpace="nowrap">
                  {st} stiffer, {r.findings.length - st} softer
                </Table.Cell>
                <Table.Cell whiteSpace="nowrap" letterSpacing="0.06em">
                  {r.groundTruth ? Object.values(r.groundTruth).map((g) => GT_SHORT[g]).join(" ") : "–"}
                </Table.Cell>
                <Table.Cell whiteSpace="nowrap">{r.outcome === "complete" || !r.outcome ? "Complete" : r.outcome === "stopped" ? "Stopped early" : "Fault"}</Table.Cell>
                <Table.Cell>
                  <Flex gap="8px" justify="flex-end">
                    <Button size="md" variant="outline" fontSize="18px" onClick={() => (a.selectResultRun(r.id), a.setUi({ resultsTab: "map" }), go("results"))} aria-label={`Open ${r.name} in Results`}>
                      <FolderOpen aria-hidden /> Open
                    </Button>
                    <Button size="md" variant="ghost" fontSize="18px" onClick={() => (a.replayRun(r.id), go("live"))} aria-label={`Replay ${r.name} on Live scan`} title="Replay on Live scan">
                      <Play aria-hidden />
                      <Wide>Replay</Wide>
                    </Button>
                    <Button size="md" variant="ghost" fontSize="18px" disabled={!saved} title={saved ? "Delete run" : "Simulated trials can be hidden in Settings, not deleted"} onClick={() => setDel(r)} aria-label={`Delete ${r.name}`}>
                      <Trash2 aria-hidden />
                      <Wide>Delete</Wide>
                    </Button>
                  </Flex>
                </Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table.Root>
      <Text color="inkMuted" fontSize="18px" mt="12px">
        Findings: suspected inclusions stiffer or softer than normal wall. Pockets: ground truth H hard, S soft, N normal, E empty.
      </Text>

      <Dialog.Root open={!!del} onOpenChange={(e) => !e.open && setDel(null)} role="alertdialog" placement="center">
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="card" maxW="600px">
              <Dialog.Header>
                <Dialog.Title fontSize="24px">Delete “{del?.name}”?</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body fontSize="19px" lineHeight="1.45">
                This removes the run and its {fmt.int(del?.presses.length ?? 0)} presses from this computer. It can’t be undone. Export it from Results first if you want to keep it.
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="outline" size="lg" fontSize="19px">
                    Keep run
                  </Button>
                </Dialog.ActionTrigger>
                <Button
                  size="lg"
                  fontSize="19px"
                  variant="solid"
                  onClick={() => {
                    if (!del) return;
                    const name = del.name;
                    void a.deleteRun(del.id).then(() => notify("Run deleted", { description: name }));
                    setDel(null);
                  }}
                >
                  <Trash2 aria-hidden /> Delete run
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}

// ---------- Detection ----------
function DetectionTab({ go }: { go: (s: ScreenId) => void }) {
  const runs = useApp((s) => s.runs);
  const sum = useMemo(() => detectionSummary(runs), [runs]);
  const rows = useMemo(() => scans(runs).map((r) => ({ r, d: detection(r) })).filter((x) => x.d), [runs]);
  const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)} %` : "–");
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : w.endsWith("s") ? "es" : "s"}`;
  if (!rows.length) return <NoScans go={go} text="No trials with ground truth yet. Scan the phantom, then set pocket contents on Results to score the run." />;
  const ratio = sum.raster.meanPresses / sum.adaptive.meanPresses;
  return (
    <Flex direction="column" gap="20px">
      <Grid templateColumns="repeat(auto-fit, minmax(260px, 1fr))" gap="14px">
        {(["hard", "soft"] as const).map((k) => (
          <Tile
            key={k}
            big={56}
            title={k === "hard" ? "Hard pockets found" : "Soft pockets found"}
            value={pct(sum[k].rate)}
            label={`${k === "hard" ? "stiffer" : "softer"} than normal: ${plural(sum[k].hits, "hit")}, ${plural(sum[k].misses, "miss")}, ${plural(sum[k].falseAlarms, "false alarm")}`}
          />
        ))}
        <Tile big={56} title="Location error" value={Number.isFinite(sum.meanLocErr) ? `${sum.meanLocErr.toFixed(1)} mm` : "–"} label={`mean over hits in ${sum.runs} completed trials with ground truth`} />
        <Tile
          big={56}
          title="Adaptive vs raster"
          value={Number.isFinite(ratio) ? `${ratio.toFixed(1)}× fewer` : "–"}
          label={`presses: ${fmt.int(sum.adaptive.meanPresses)} vs ${fmt.int(sum.raster.meanPresses)} mean (${sum.adaptive.runs} and ${sum.raster.runs} runs)`}
        />
      </Grid>
      <Table.Root size="md" css={TABLE_CSS} bg="transparent">
        <Table.Header>
          <Table.Row>
            <Th>Run</Th>
            <Th>Mode</Th>
            <Th>Ended</Th>
            <Th>Hard: hits / misses / false alarms</Th>
            <Th>Soft: hits / misses / false alarms</Th>
            <Th end>Mean location error</Th>
            <Th end>Presses</Th>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map(({ r, d }) => (
            <Table.Row key={r.id}>
              <Table.Cell fontWeight="600" whiteSpace="nowrap">{r.name}</Table.Cell>
              <Table.Cell>{modeName(r)}</Table.Cell>
              <Table.Cell>{(r.outcome ?? "complete") === "complete" ? "Complete" : "Ended early, not scored"}</Table.Cell>
              <Table.Cell>
                {d!.hard.hits} / {d!.hard.misses} / {d!.hard.falseAlarms}
              </Table.Cell>
              <Table.Cell>
                {d!.soft.hits} / {d!.soft.misses} / {d!.soft.falseAlarms}
              </Table.Cell>
              <Table.Cell textAlign="end">{d!.locErrs.length ? fmt.mm(mean(d!.locErrs)) : "–"}</Table.Cell>
              <Table.Cell textAlign="end">{fmt.int(r.presses.length)}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Flex>
  );
}

// ---------- Calibration ----------
function CalibrationTab({ go }: { go: (s: ScreenId) => void }) {
  const { calib, runs, status, busy } = useApp(useShallow((s) => ({ calib: s.calib, runs: s.runs, status: s.status, busy: s.busy })));
  const a = useApp.getState();
  const [n, setN] = useState(calib.n);
  const stored = runs.find((r) => r.mode === "calib");
  const live = calib.presses.length > 0;
  const stats = live ? calib.stats : stored ? calibStats(stored.presses) : null;
  const at = live ? calib.at : stored ? { x: stored.presses[0]?.x ?? 0, theta: stored.presses[0]?.theta ?? 0 } : null;
  const connected = status.link === "connected";
  const canRun = connected && status.state !== "error" && !busy;
  return (
    <Flex direction="column" gap="18px">
      <Flex gap="16px" align="flex-end" wrap="wrap">
        <NumField label="Presses" value={n} min={3} max={100} onChange={setN} />
        <Button size="lg" fontSize="19px" variant="solid" disabled={!canRun} onClick={() => void a.runCalibration(n)}>
          <Target aria-hidden /> {calib.running ? "Pressing…" : `Press this spot ${n} times`}
        </Button>
        <Text fontSize="19px" color="inkMuted" pb="10px" flex="1" minW="320px">
          Probe at x {fmt.mm(status.x)}, θ {fmt.deg(status.theta)}. Jog to a normal-wall spot on the Device screen first.
        </Text>
      </Flex>
      {stats && at ? (
        <>
          <Text fontSize="19px">
            {live ? "This session" : `Stored series (${stored?.name})`}: {stats.n} presses at x {fmt.mm(at.x)}, θ {fmt.deg(at.theta)}. Mean {stats.mean.toFixed(2)} nominal N/mm, spread {stats.cvPct.toFixed(1)} %.
          </Text>
          <Grid templateColumns="repeat(auto-fit, minmax(240px, 1fr))" gap="14px">
            <Tile value={stats.mean.toFixed(2)} label="mean stiffness, nominal N/mm" />
            <Tile value={stats.sd.toFixed(3)} label="standard deviation, nominal N/mm" />
            <Tile value={`${stats.cvPct.toFixed(1)} %`} label={`spread (CV), range ${stats.min.toFixed(2)}–${stats.max.toFixed(2)}`} />
            <Tile value={`${signed(stats.driftPctPer10)} %`} label="drift per 10 presses (linear fit)" />
          </Grid>
          <Box borderRadius="ctl" borderWidth="1px" borderColor="line" p="12px 16px 8px">
            <Flex justify="space-between" align="baseline" wrap="wrap" gap="8px 24px" mb="4px">
              <Text as="h3" fontSize="20px" fontWeight="600">
                Stiffness of each press
              </Text>
              <ChartKey />
            </Flex>
            <Box h="420px">
              <SeriesChart ys={stats.series.map((s) => s.k)} mean={stats.mean} sd={stats.sd} />
            </Box>
          </Box>
        </>
      ) : (
        <Empty icon={Gauge} text={connected ? "No calibration series yet. Jog to a normal-wall spot, then press it to measure repeatability." : "No calibration series yet. Connect and home the device, then press one normal-wall spot."}>
          {!connected && (
            <Button size="lg" fontSize="19px" variant="solid" onClick={() => go("connect")}>
              <Crosshair aria-hidden /> Go to Device
            </Button>
          )}
        </Empty>
      )}
    </Flex>
  );
}

/** One-line chart key: drawn swatches that match the chart's marks. */
function ChartKey() {
  const item = (color: string, svg: ReactNode, text: string) => (
    <Flex as="li" align="center" gap="8px">
      <Box as="span" color={color} display="inline-flex">
        <svg width="30" height="14" aria-hidden>
          {svg}
        </svg>
      </Box>
      {text}
    </Flex>
  );
  return (
    <Flex as="ul" listStyleType="none" gap="20px" wrap="wrap" fontSize="18px" color="inkMuted" m={0} p={0} aria-label="Chart key">
      {item("accent", <circle cx="15" cy="7" r="5" fill="currentColor" />, "each press")}
      {item("ink", <line x1="1" x2="29" y1="7" y2="7" stroke="currentColor" strokeWidth="2.5" />, "mean")}
      {item("inkMuted", <line x1="1" x2="29" y1="7" y2="7" stroke="currentColor" strokeWidth="1.5" strokeDasharray="6 5" />, "±1 standard deviation")}
    </Flex>
  );
}

/** Stiffness per press with mean and ±1 SD lines (uPlot); rebuilt when the theme changes. */
function SeriesChart({ ys, mean, sd }: { ys: number[]; mean: number; sd: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const pal = usePalette();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const xs = ys.map((_, i) => i + 1);
    const font = `500 18px ${FONT}`;
    const ax = (label: string): uPlot.Axis => ({ label, stroke: pal.inkMuted, font, labelFont: font, labelSize: 30, size: 60, grid: { stroke: pal.chartGrid, width: 1 }, ticks: { stroke: pal.chartTick, width: 1 } });
    const u = new uPlot(
      {
        width: el.clientWidth,
        height: el.clientHeight,
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false } },
        axes: [ax("press number"), ax("stiffness (nominal N/mm)")],
        series: [
          {},
          { stroke: "transparent", width: 0, points: { show: true, size: 10, fill: pal.accent, stroke: pal.accent } },
          { stroke: pal.ink, width: 2.5, points: { show: false } },
          { stroke: pal.inkMuted, width: 1.5, dash: [6, 5], points: { show: false } },
          { stroke: pal.inkMuted, width: 1.5, dash: [6, 5], points: { show: false } },
        ],
      },
      [xs, ys, xs.map(() => mean), xs.map(() => mean + sd), xs.map(() => mean - sd)],
      el,
    );
    const ro = new ResizeObserver(([e]) => u.setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => (ro.disconnect(), u.destroy());
  }, [ys, mean, sd, pal]);
  return (
    <Box
      ref={ref}
      w="100%"
      h="100%"
      role="img"
      aria-label={`Stiffness of ${ys.length} calibration presses: mean ${mean.toFixed(2)} nominal N/mm (solid line), plus or minus one standard deviation ${sd.toFixed(3)} (dashed lines)`}
    />
  );
}

// ---------- Step loss ----------
function StepLossTab({ go }: { go: (s: ScreenId) => void }) {
  const runs = useApp((s) => s.runs);
  const list = scans(runs).filter((r) => r.stepLoss);
  const advs = list.map((r) => Math.abs(r.stepLoss!.adv_mm));
  const rots = list.map((r) => Math.abs(r.stepLoss!.rot_deg));
  if (!list.length) return <NoScans go={go} text="No rehoming data yet. Each completed scan records how far the axes were off when they rehomed." />;
  return (
    <Flex direction="column" gap="20px">
      <Grid templateColumns="repeat(auto-fit, minmax(240px, 1fr))" gap="14px">
        <Tile value={`${mean(advs).toFixed(2)} mm`} label="mean advance error at rehome" />
        <Tile value={`${Math.max(...advs).toFixed(2)} mm`} label="worst advance error" />
        <Tile value={`${mean(rots).toFixed(2)}°`} label="mean rotation error at rehome" />
        <Tile value={`${Math.max(...rots).toFixed(2)}°`} label="worst rotation error" />
      </Grid>
      <Table.Root size="md" css={TABLE_CSS} bg="transparent">
        <Table.Header>
          <Table.Row>
            <Th>Run</Th>
            <Th>Mode</Th>
            <Th>Date</Th>
            <Th end>Presses</Th>
            <Th end>Advance error</Th>
            <Th end>Rotation error</Th>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {list.map((r) => (
            <Table.Row key={r.id}>
              <Table.Cell fontWeight="600" whiteSpace="nowrap">{r.name}</Table.Cell>
              <Table.Cell>{modeName(r)}</Table.Cell>
              <Table.Cell>{fmt.date(r.startedAt)}</Table.Cell>
              <Table.Cell textAlign="end">{fmt.int(r.presses.length)}</Table.Cell>
              <Table.Cell textAlign="end">{signed(r.stepLoss!.adv_mm)} mm</Table.Cell>
              <Table.Cell textAlign="end">{signed(r.stepLoss!.rot_deg)}°</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
      <Flex align="center" gap="8px" color="inkMuted" fontSize="18px">
        <Ruler size={20} aria-hidden />
        <Text>Signed error between where the axes thought they were and the home switch, measured when each scan rehomed.</Text>
      </Flex>
    </Flex>
  );
}
