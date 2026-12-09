// Results: the final map on the tube (scene) and in the rail; findings, adaptive vs raster, save and export.
// Selecting a cell (on the tube or the 2D map) opens a floating "Selected cell" card over the scene with every
// press in that cell, the fit window and k / R² / noise / peak for the selected press (grafted from 03 Bench).
import { useMemo, useState } from "react";
import { Box, Button, CloseButton, Flex, Grid, Input, NativeSelect, Tabs, Text } from "@chakra-ui/react";
import { BarChart3, FileJson, FileSpreadsheet, Play, Save } from "lucide-react";
import {
  CLASS_LABEL,
  curvePoints,
  exportRunCSV,
  exportRunJSON,
  findingTitle,
  fitCurve,
  fmt,
  formatRel,
  safeFilename,
  unrollCells,
  type Finding,
  type Run,
  type ScreenId,
} from "@pm/core";
import { comparisonFor, useApp, useResultRun, useShallow } from "@pm/core/react";
import { Big, Card, Empty, Label, StatusChip, useThetaFmt } from "../ui/hud";
import { MapPanel } from "../ui/MapPanel";
import { FitReadout, ForceChart, type Curve } from "../ui/ForceChart";
import { Rail, RailSlot, SceneLayer, notify } from "../ui/chrome";
import { usePalette } from "../theme";

const MODE: Record<string, string> = { adaptive: "Adaptive", raster: "Raster", calib: "Calibration" };
/** Key numbers in the Run card: 52 px at 1920, 40 px at 1440 (the rail narrows to 460 px there). */
const KEY = "clamp(40px, 2.7vw, 52px)";
const PASS: Record<string, string> = { coarse: "coarse pass", fine: "fine pass", raster: "raster pass", calib: "calibration" };

export function ResultsScreen({ go }: { go: (s: ScreenId) => void }) {
  const run = useResultRun();
  const selectedId = useApp((s) => s.selectedPressId);

  if (!run)
    return (
      <RailSlot>
        <Rail screen="results" label="Results">
          <Card title="No results yet">
            <Empty icon={BarChart3} text="Run a scan, or open a saved run from Trials, to see its map and findings here.">
              <Button size="lg" fontSize="18px" variant="solid" onClick={() => go("setup")}>
                Set up a scan
              </Button>
              <Button size="lg" fontSize="18px" variant="outline" onClick={() => go("trials")}>
                Open Trials
              </Button>
            </Empty>
          </Card>
        </Rail>
      </RailSlot>
    );

  return (
    <>
      <SceneLayer>{selectedId != null && <CellCard run={run} id={selectedId} />}</SceneLayer>
      <RailSlot>
        <Rail screen="results" label="Results">
          <RunCard run={run} go={go} />
          <MapCard run={run} go={go} />
        </Rail>
      </RailSlot>
    </>
  );
}

// ---------- Run: picker, key numbers, save, export ----------
function RunCard({ run, go }: { run: Run; go: (s: ScreenId) => void }) {
  const { runs, scanRun, savedIds } = useApp(useShallow((s) => ({ runs: s.runs, scanRun: s.scan.run, savedIds: s.savedIds })));
  const P = usePalette();
  const a = useApp.getState();
  const [name, setName] = useState("");
  const options = useMemo(() => {
    const list = runs.filter((r) => r.mode !== "calib");
    return scanRun && !list.some((r) => r.id === scanRun.id) ? [scanRun, ...list] : list;
  }, [runs, scanRun]);
  const saved = savedIds.includes(run.id);
  const stiff = run.findings.filter((f) => f.cls === "stiffer").length;
  const soft = run.findings.length - stiff;

  const save = () => {
    const n = name.trim() || run.name;
    void a.saveRun(n).then((r) => {
      setName("");
      if (r) notify(saved ? "Run renamed" : "Run saved", { description: r.name });
    });
  };
  const exp = (kind: "CSV" | "JSON") => {
    (kind === "CSV" ? exportRunCSV : exportRunJSON)(run);
    notify(`Exported ${kind}`, { description: `${safeFilename(run.name)}.${kind.toLowerCase()} in your Downloads folder` });
  };

  return (
    <Card title="Run" flexShrink={0}>
      <NativeSelect.Root size="lg">
        <NativeSelect.Field
          aria-label="Run shown"
          fontSize="18px"
          value={run.id}
          onChange={(e) => a.selectResultRun(e.currentTarget.value)}
          bg="raised"
          color="ink"
          borderColor="edge"
        >
          {options.map((r) => (
            <option key={r.id} value={r.id} style={{ background: P.surface, color: P.ink }}>
              {r.name} ({MODE[r.mode]}, {fmt.date(r.startedAt)})
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator color="inkMuted" />
      </NativeSelect.Root>

      <Grid templateColumns="repeat(3, minmax(0, 1fr))" columnGap="20px" mt="16px" alignItems="start">
        <Box minW={0}>
          <Big size={KEY}>{fmt.int(run.presses.length)}</Big>
          <Label size={18}>presses, {MODE[run.mode].toLowerCase()}</Label>
        </Box>
        <Box minW={0}>
          <Big size={KEY}>{fmt.min(run.duration_s)}</Big>
          <Label size={18}>scan time</Label>
        </Box>
        <Box minW={0}>
          <Big size={KEY}>{run.findings.length}</Big>
          <Label size={18}>suspected inclusions</Label>
          <Label size={18} color="ink">
            {stiff} stiffer, {soft} softer
          </Label>
        </Box>
      </Grid>

      {run.outcome && run.outcome !== "complete" && (
        <Box mt="12px">
          <StatusChip kind={run.outcome === "error" ? "fault" : "caution"} size={18}>
            {run.outcome === "error" ? "Ended by a fault" : "Stopped early"}: partial map
          </StatusChip>
        </Box>
      )}

      <Flex gap="10px" mt="18px">
        <Input
          size="lg"
          fontSize="18px"
          flex="1"
          minW={0}
          aria-label="Run name"
          placeholder={run.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !(saved && !name.trim()) && save()}
          autoComplete="off"
          bg="raised"
          borderColor="edge"
          color="ink"
          _placeholder={{ color: "inkMuted" }}
        />
        <Button size="lg" fontSize="18px" variant="solid" disabled={saved && !name.trim()} onClick={save} flexShrink={0}>
          <Save aria-hidden /> {saved ? "Rename" : "Save run"}
        </Button>
      </Flex>
      <Flex gap="10px" mt="10px" wrap="wrap">
        <Button size="lg" fontSize="18px" variant="outline" onClick={() => exp("CSV")}>
          <FileSpreadsheet aria-hidden /> Export CSV
        </Button>
        <Button size="lg" fontSize="18px" variant="outline" onClick={() => exp("JSON")}>
          <FileJson aria-hidden /> Export JSON
        </Button>
        {runs.some((r) => r.id === run.id) && (
          <Button size="lg" fontSize="18px" variant="ghost" onClick={() => (a.replayRun(run.id), go("live"))}>
            <Play aria-hidden /> Replay on Live
          </Button>
        )}
      </Flex>
    </Card>
  );
}

// ---------- Map and findings | Adaptive vs raster ----------
function MapCard({ run, go }: { run: Run; go: (s: ScreenId) => void }) {
  const tab = useApp((s) => s.ui.resultsTab);
  const selectedId = useApp((s) => s.selectedPressId);
  const a = useApp.getState();
  const cells = useMemo(() => unrollCells(run), [run]);
  return (
    <Card flexShrink={0} p="16px" pt="10px">
      <Tabs.Root value={tab} onValueChange={(e) => a.setUi({ resultsTab: e.value as "map" | "compare" })} variant="line">
        <Tabs.List borderColor="line">
          <Tabs.Trigger value="map" fontSize="19px" color="inkMuted" _selected={{ color: "strong", fontWeight: "650" }} px="10px">
            Map and findings
          </Tabs.Trigger>
          <Tabs.Trigger value="compare" fontSize="19px" color="inkMuted" _selected={{ color: "strong", fontWeight: "650" }} px="10px">
            Adaptive vs raster
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="map" pt="14px">
          <Box h="clamp(340px, 40vh, 440px)">
            <MapPanel
              cells={cells}
              region={run.region}
              findings={run.findings}
              selectedId={selectedId}
              onCellClick={(c) => a.selectPress(c.id)}
              fs={18}
              compact
              ariaLabel="Final unrolled stiffness map. Click a cell to see its force–depth curves."
            />
          </Box>
          <Text fontSize="18px" color="inkMuted" mt="10px" lineHeight="1.35">
            Click a cell here or on the tube to see its force–depth curves.
          </Text>
          <Findings run={run} />
        </Tabs.Content>
        <Tabs.Content value="compare" pt="14px">
          <Compare run={run} go={go} />
        </Tabs.Content>
      </Tabs.Root>
    </Card>
  );
}

function Findings({ run }: { run: Run }) {
  const th = useThetaFmt();
  const locErr = (f: Finding) => (f.locErr_mm !== undefined ? fmt.mm(f.locErr_mm) : run.groundTruth ? "–" : "no ground truth");
  return (
    <Box mt="18px">
      <Text as="h3" fontSize="20px" fontWeight="600" mb="6px">
        Suspected inclusions
      </Text>
      {run.findings.length === 0 ? (
        <Text fontSize="18px" lineHeight="1.4">
          No region differs from normal wall beyond the thresholds.
        </Text>
      ) : (
        <Box as="ul" listStyleType="none" m={0} p={0}>
          {run.findings.map((f, i) => (
            <Box as="li" key={i} title={findingTitle(f)} py="12px" borderTopWidth="1px" borderColor="line">
              <Flex align="baseline" justify="space-between" gap="12px">
                <Flex align="baseline" gap="10px" minW={0}>
                  <Text as="span" className="disp" fontSize="28px" lineHeight="1" w="20px" textAlign="center" color="strong" aria-hidden>
                    {f.cls === "stiffer" ? "+" : "−"}
                  </Text>
                  <Text as="span" fontSize="19px" fontWeight="600">
                    {CLASS_LABEL[f.cls]}
                  </Text>
                </Flex>
                <Text as="span" fontSize="18px" color="inkMuted" whiteSpace="nowrap">
                  mean{" "}
                  <Text as="span" className="disp" fontSize="32px" color="strong">
                    {formatRel(f.meanRel)}
                  </Text>
                </Text>
              </Flex>
              <Grid as="dl" templateColumns="auto minmax(0, 1fr) auto auto" columnGap="12px" rowGap="2px" mt="6px" pl="30px" fontSize="18px" lineHeight="1.35">
                <Text as="dt" color="inkMuted">
                  centre
                </Text>
                <Text as="dd">
                  {fmt.mm(f.x, 0)}, {th(f.theta)}
                </Text>
                <Text as="dt" color="inkMuted">
                  pocket
                </Text>
                <Text as="dd">{f.nearestPocket ?? "–"}</Text>
                <Text as="dt" color="inkMuted">
                  size
                </Text>
                <Text as="dd">
                  {f.extentX.toFixed(0)} mm × {th(f.extentTheta)}
                </Text>
                <Text as="dt" color="inkMuted">
                  error
                </Text>
                <Text as="dd" whiteSpace="nowrap">
                  {locErr(f)}
                </Text>
              </Grid>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

function Compare({ run, go }: { run: Run; go: (s: ScreenId) => void }) {
  const cmp = useMemo(() => comparisonFor(run), [run]);
  const aCells = useMemo(() => (cmp ? unrollCells(cmp.adaptive) : []), [cmp]);
  const rCells = useMemo(() => (cmp ? unrollCells(cmp.raster) : []), [cmp]);
  const a = useApp.getState();
  if (!cmp)
    return (
      <Text fontSize="18px" lineHeight="1.4">
        No comparison for this run. A raster run can be replayed through the adaptive planner; an adaptive run on the simulator is compared with a raster on the same phantom.
      </Text>
    );
  const c = cmp.cmp;
  return (
    <Flex direction="column" gap="16px">
      <Text fontSize="18px" color="inkMuted" lineHeight="1.35">
        {cmp.label}
      </Text>
      <Flex gap="28px" align="flex-end" wrap="wrap">
        <Box>
          <Big size={72}>{Number.isFinite(c.ratio) ? `${c.ratio.toFixed(1)}×` : "–"}</Big>
          <Label size={18} color="ink">
            fewer presses with adaptive
          </Label>
        </Box>
        <Box>
          <Big size={40}>{Number.isFinite(c.timeRatio) ? `${c.timeRatio.toFixed(1)}×` : "–"}</Big>
          <Label size={18}>less scan time</Label>
        </Box>
      </Flex>
      <Text fontSize="19px" lineHeight="1.4">
        {c.sameInclusions
          ? `Same suspected inclusions found by both: ${c.matched} of ${cmp.raster.findings.length}.`
          : `Not the same: ${c.onlyRaster.length} found only by raster, ${c.onlyAdaptive.length} only by adaptive (matched ${c.matched}).`}
      </Text>
      {(["adaptive", "raster"] as const).map((m) => (
        <Box key={m} pt="14px" borderTopWidth="1px" borderColor="line">
          <Flex align="baseline" justify="space-between" gap="12px" wrap="wrap" mb="8px">
            <Text as="h3" fontSize="20px" fontWeight="600">
              {m === "adaptive" ? "Adaptive" : "Raster"}
            </Text>
            <Text fontSize="18px" color="inkMuted" whiteSpace="nowrap">
              <Text as="span" className="disp" fontSize="32px" color="strong">
                {fmt.int(c[m].presses)}
              </Text>{" "}
              presses,{" "}
              <Text as="span" className="disp" fontSize="32px" color="strong">
                {fmt.minutes(c[m].minutes)}
              </Text>
            </Text>
          </Flex>
          <Box h="clamp(240px, 27vh, 300px)">
            <MapPanel cells={m === "adaptive" ? aCells : rCells} region={run.region} findings={cmp[m].findings} fs={18} legend={false} compact ariaLabel={`${m} map`} />
          </Box>
        </Box>
      ))}
      {run.mode === "raster" && (
        <Button alignSelf="flex-start" size="lg" fontSize="18px" variant="outline" onClick={() => (a.replayRun(run.id), go("live"))}>
          <Play aria-hidden /> Watch the raster replay on Live
        </Button>
      )}
    </Flex>
  );
}

// ---------- Selected cell (03 Bench graft): every press in the cell, fit overlay, k / R² / noise / peak ----------
function CellCard({ run, id }: { run: Run; id: number }) {
  const th = useThetaFmt();
  const P = usePalette();
  const cells = useMemo(() => unrollCells(run), [run]);
  const cell = cells.find((c) => c.id === id);
  const presses = useMemo(() => {
    if (!cell) return [];
    return run.presses.filter((p) => p.pass !== "calib" && p.x >= cell.x0 - 1e-6 && p.x <= cell.x1 + 1e-6 && p.theta >= cell.th0 - 1e-6 && p.theta <= cell.th1 + 1e-6);
  }, [run, cell]);
  const sel = run.presses.find((p) => p.id === id);
  const selPoints = useMemo(() => (sel ? curvePoints(sel.samples, sel.contactDepth) : []), [sel]);
  const fit = useMemo(() => fitCurve(selPoints), [selPoints]);
  const curves = useMemo<Curve[]>(
    () =>
      presses
        .filter((p) => p.id !== id)
        .map((p): Curve => ({ points: curvePoints(p.samples, p.contactDepth), emphasis: "alt" }))
        .concat(sel ? [{ points: selPoints, emphasis: "current" }] : []),
    [presses, id, sel, selPoints],
  );
  if (!cell || !sel) return null;
  const others = presses.length - 1;
  const cls = sel.cls ?? "normal";
  return (
    <Card
      position="absolute"
      left="24px"
      bottom="24px"
      w="clamp(380px, 27vw, 520px)"
      boxShadow="float"
      p="18px"
      role="region"
      aria-label="Selected cell"
      title={`Cell at ${fmt.mm(cell.x, 0)}, ${th(cell.theta)}`}
      aside={<CloseButton size="md" aria-label="Close selected cell" title="Close" color="inkMuted" mt="-6px" mr="-6px" onClick={() => useApp.getState().selectPress(null)} />}
    >
      <Flex align="baseline" gap="10px" wrap="wrap" mt="-4px">
        {cls !== "normal" && (
          <Text as="span" className="disp" fontSize="26px" lineHeight="1" color="strong" aria-hidden>
            {cls === "stiffer" ? "+" : "−"}
          </Text>
        )}
        <Text as="span" fontSize="19px" fontWeight="600">
          {CLASS_LABEL[cls]}
        </Text>
        <Text as="span" fontSize="18px" color="inkMuted">
          <Text as="span" className="disp" fontSize="32px" color="strong">
            {formatRel(sel.relStiffness)}
          </Text>{" "}
          relative, {PASS[sel.pass] ?? sel.pass}
        </Text>
      </Flex>
      <Flex gap="16px" fontSize="18px" color="inkMuted" align="center" mt="8px" wrap="wrap" lineHeight="1.2">
        <Flex align="center" gap="6px">
          <Box w="22px" h="3px" bg="accent" borderRadius="2px" /> this press
        </Flex>
        {others > 0 && (
          <Flex align="center" gap="6px">
            <svg width="22" height="4" aria-hidden>
              <line x1="0" y1="2" x2="22" y2="2" stroke={P.inkMuted} strokeWidth="2" strokeDasharray="6 4" />
            </svg>
            {others} other {others === 1 ? "press" : "presses"} here
          </Flex>
        )}
        <Flex align="center" gap="6px">
          <svg width="22" height="4" aria-hidden>
            <line x1="1" y1="2" x2="21" y2="2" stroke={P.ink} strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" />
          </svg>
          fit
        </Flex>
      </Flex>
      <Box h="clamp(190px, 25vh, 260px)" mt="6px">
        <ForceChart curves={curves} limits={run.limits} fs={18} fit={fit} readout ariaLabel="Force–depth curves of every press in the selected cell; the selected press is solid, the others dashed" />
      </Box>
      {/* Four readouts across need ~110 px each; below that they go 2 × 2 so "0.998" never breaks (card is 520 px at 1920, 389 at 1440). */}
      <Box mt="10px" hideBelow="2xl">
        <FitReadout fit={fit} peak={sel.peakForce} fs={18} />
      </Box>
      <Box mt="10px" hideFrom="2xl">
        <FitReadout fit={fit} peak={sel.peakForce} fs={18} columns={2} />
      </Box>
    </Card>
  );
}
