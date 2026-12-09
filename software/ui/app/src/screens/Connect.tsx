// Device: source, link, axes, homing, jog, tare and a single test press with its fitted curve.
// Everything lives in the rail; the scene frames the probe on this screen.
import { useMemo, type ReactNode } from "react";
import { Box, Button, Flex, Grid, SegmentGroup, Spinner, Text } from "@chakra-ui/react";
import { Activity, ArrowDownToLine, ArrowUpFromLine, CircleCheck, Diamond, Home, Plug, RotateCcw, Scale, Unplug } from "lucide-react";
import { arcMm, curvePoints, fitCurve, type Axis } from "@pm/core";
import { useApp, useShallow } from "@pm/core/react";
import { Card, Count, Empty, Label, StatusChip } from "../ui/hud";
import { ForceChart, FitReadout } from "../ui/ForceChart";
import { Rail, RailSlot } from "../ui/chrome";

const FS = 18;
const NUM = "clamp(32px, 2.1vw, 40px)";

export function ConnectScreen() {
  return (
    <RailSlot>
      <Rail screen="connect" label="Device">
        <FaultBanner />
        <ConnectionCard />
        <AxesCard />
        <JogCard />
        <TestPressCard />
      </Rail>
    </RailSlot>
  );
}

function useDevice() {
  const d = useApp(
    useShallow((s) => ({
      status: s.status,
      busy: s.busy,
      lastError: s.lastError,
      sourceKind: s.sourceKind,
    })),
  );
  const connected = d.status.link === "connected";
  const fault = d.status.link === "error" || d.status.state === "error";
  const homedAll = d.status.homed.adv && d.status.homed.rot && d.status.homed.press;
  return {
    ...d,
    connected,
    fault,
    homedAll,
    canMove: connected && !fault && !d.busy,
  };
}

// ---------- fault banner (top of the rail, only when faulted) ----------
function FaultBanner() {
  const { status, fault, lastError } = useDevice();
  if (!fault) return null;
  const a = useApp.getState();
  const portLost = status.error?.code === "PORT_LOST" || status.link === "error";
  const fix = portLost ? "After reconnecting, home all axes again before scanning." : "Check that nothing blocks the probe or the gear first.";
  return (
    <Card borderWidth="2px" borderColor="ink" role="alert" flexShrink={0}>
      <StatusChip kind="fault" size={FS}>
        {portLost ? (useApp.getState().sourceKind === "device" ? "Bluetooth link lost" : "USB link lost") : "Axis fault"}
      </StatusChip>
      <Text mt="12px" fontSize="20px" fontWeight="600" lineHeight="1.35">
        {status.error?.msg ?? lastError ?? "The device reported a fault."}
      </Text>
      <Text mt="6px" fontSize={`${FS}px`} color="inkMuted" lineHeight="1.4">
        {fix}
      </Text>
      <Flex gap="10px" mt="14px" wrap="wrap">
        {portLost ? (
          <>
            <Button size="lg" fontSize={`${FS}px`} variant="solid" onClick={() => (a.clearFault(), void a.connect())}>
              <Plug aria-hidden /> Reconnect
            </Button>
            <Button size="lg" fontSize={`${FS}px`} variant="outline" onClick={() => a.clearFault()}>
              Clear fault
            </Button>
          </>
        ) : (
          <>
            <Button size="lg" fontSize={`${FS}px`} variant="solid" onClick={() => a.clearFault()}>
              <RotateCcw aria-hidden /> Clear fault
            </Button>
            <Button size="lg" fontSize={`${FS}px`} variant="outline" onClick={() => (a.clearFault(), void a.home())}>
              <Home aria-hidden /> Clear and home
            </Button>
          </>
        )}
      </Flex>
    </Card>
  );
}

// ---------- connection ----------
function LinkStatus() {
  const { status, busy } = useDevice();
  const row = (icon: ReactNode, word: string) => (
    <Flex align="center" gap="8px" fontSize="20px" fontWeight="600" color="ink" whiteSpace="nowrap">
      {icon}
      {word}
    </Flex>
  );
  if (status.link === "connecting" || busy === "connecting") return row(<Spinner size="sm" color="ink" />, "Connecting…");
  if (status.link === "connected") return row(<CircleCheck size={22} aria-hidden />, "Connected");
  if (status.link === "error")
    return (
      <StatusChip kind="fault" size={FS}>
        Link lost
      </StatusChip>
    );
  return row(<Unplug size={22} aria-hidden />, "Disconnected");
}

function ConnectionCard() {
  const { sourceKind, status, busy, connected, fault, lastError } = useDevice();
  const a = useApp.getState();
  const webSerial = typeof navigator !== "undefined" && "bluetooth" in navigator;
  const connecting = status.link === "connecting" || busy === "connecting";
  return (
    <Card title="Connection" aside={<LinkStatus />} flexShrink={0}>
      <Label size={FS}>
        <span id="src-l">Data source</span>
      </Label>
      <SegmentGroup.Root
        mt="8px"
        size="lg"
        w="100%"
        value={sourceKind}
        onValueChange={(e) => e.value && a.setSourceKind(e.value as "simulator" | "device")}
        aria-labelledby="src-l"
        disabled={connecting}
      >
        <SegmentGroup.Indicator />
        <SegmentGroup.Items
          flex="1"
          justifyContent="center"
          fontSize={`${FS}px`}
          items={[
            { value: "simulator", label: "Simulator" },
            { value: "device", label: "Device (Bluetooth)", disabled: !webSerial },
          ]}
        />
      </SegmentGroup.Root>
      {!webSerial && (
        <Text mt="8px" fontSize={`${FS}px`} color="inkMuted" lineHeight="1.35">
          The Bluetooth link needs Chrome on a desktop; the simulator works everywhere.
        </Text>
      )}

      <Grid templateColumns="auto 1fr" columnGap="16px" rowGap="6px" mt="16px" fontSize={`${FS + 1}px`} alignItems="baseline">
        <Text color="inkMuted">Link</Text>
        <Text truncate title={status.port ?? undefined}>
          {status.port ?? "–"}
        </Text>
        <Text color="inkMuted">Firmware</Text>
        <Text truncate>{status.firmware ?? "–"}</Text>
      </Grid>

      {status.link !== "error" && (
        <Flex gap="10px" mt="16px" wrap="wrap">
          {connected ? (
            <Button size="lg" fontSize={`${FS}px`} variant="outline" onClick={() => void a.disconnect()}>
              <Unplug aria-hidden /> Disconnect
            </Button>
          ) : (
            <Button
              size="lg"
              fontSize={`${FS}px`}
              variant="solid"
              loading={connecting}
              loadingText={sourceKind === "simulator" ? "Starting simulator…" : "Choose PalpMapper…"}
              onClick={() => (fault && a.clearFault(), void a.connect())}
            >
              <Plug aria-hidden /> Connect
            </Button>
          )}
        </Flex>
      )}
      {lastError && !fault && (
        <Flex mt="14px" direction="column" gap="8px" role="alert">
          <StatusChip kind="caution" size={FS}>
            Needs attention
          </StatusChip>
          <Text fontSize={`${FS}px`} lineHeight="1.4">
            {lastError}
          </Text>
        </Flex>
      )}
    </Card>
  );
}

// ---------- axes ----------
function Homed({ on }: { on: boolean }) {
  return (
    <Flex align="center" gap="6px" fontSize={`${FS}px`} color={on ? "ink" : "inkMuted"} fontWeight={on ? "500" : "600"} whiteSpace="nowrap">
      {on ? <CircleCheck size={20} aria-hidden /> : <Diamond size={20} aria-hidden />}
      {on ? "Homed" : "Not homed"}
    </Flex>
  );
}

function Readout({ name, value, decimals, unit, foot }: { name: string; value: number | null; decimals: number; unit: string; foot: ReactNode }) {
  return (
    <Box minW={0}>
      <Label size={FS}>{name}</Label>
      <Flex align="baseline" gap="6px" mt="6px" mb="6px" minW={0}>
        <Box className="disp" fontSize={NUM} whiteSpace="nowrap">
          {value === null ? "–" : <Count value={value} decimals={decimals} suffix={unit === "°" ? "°" : undefined} />}
        </Box>
        {unit !== "°" && value !== null && (
          <Text as="span" fontSize={`${FS}px`} color="inkMuted" whiteSpace="nowrap">
            {unit}
          </Text>
        )}
      </Flex>
      {foot}
    </Box>
  );
}

function AxesCard() {
  const { status, busy, connected, homedAll, canMove, fault } = useDevice();
  const thetaUnits = useApp((s) => s.settings.thetaUnits);
  const a = useApp.getState();
  const v = (n: number) => (connected ? n : null);
  const homing = busy === "homing";
  const theta = thetaUnits === "mm" ? { value: v(arcMm(status.theta)), decimals: 0, unit: "mm arc" } : { value: v(status.theta), decimals: 0, unit: "°" };
  const axes: {
    axis: Axis;
    name: string;
    value: number | null;
    decimals: number;
    unit: string;
  }[] = [
    {
      axis: "adv",
      name: "Advance",
      value: v(status.x),
      decimals: 1,
      unit: "mm",
    },
    { axis: "rot", name: "Rotation", ...theta },
    {
      axis: "press",
      name: "Press depth",
      value: v(status.depth),
      decimals: 1,
      unit: "mm",
    },
  ];
  return (
    <Card
      title="Axes"
      flexShrink={0}
      aside={
        connected && !fault ? (
          homedAll ? (
            <Flex align="center" gap="8px" fontSize="20px" fontWeight="600" whiteSpace="nowrap">
              <CircleCheck size={22} aria-hidden /> Ready
            </Flex>
          ) : (
            <StatusChip kind="caution" size={FS}>
              Not homed
            </StatusChip>
          )
        ) : null
      }
    >
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" columnGap="16px" rowGap="18px">
        {axes.map((ax) => (
          <Readout key={ax.axis} name={ax.name} value={ax.value} decimals={ax.decimals} unit={ax.unit} foot={connected ? <Homed on={status.homed[ax.axis]} /> : null} />
        ))}
        <Readout
          name="Force"
          value={v(status.force)}
          decimals={2}
          unit="N"
          foot={
            connected ? (
              <Text fontSize={`${FS}px`} color="inkMuted">
                nominal
              </Text>
            ) : null
          }
        />
      </Grid>
      {connected && !homedAll && !fault && (
        <Text mt="14px" fontSize={`${FS}px`} color="inkMuted" lineHeight="1.4">
          Home all axes before scanning. Jogging works now.
        </Text>
      )}
      <Flex gap="10px" mt="16px" wrap="wrap">
        <Button size="lg" fontSize={`${FS}px`} variant={homedAll ? "outline" : "solid"} disabled={!canMove} loading={homing} loadingText="Homing…" onClick={() => void a.home()}>
          <Home aria-hidden /> Home all
        </Button>
        <Button size="lg" fontSize={`${FS}px`} variant="outline" disabled={!canMove} loading={busy === "tare"} loadingText="Taring…" onClick={() => void a.tare()}>
          <Scale aria-hidden /> Tare load cell
        </Button>
      </Flex>
    </Card>
  );
}

// ---------- jog ----------
function JogCard() {
  const { canMove, connected, fault } = useDevice();
  const a = useApp.getState();
  const step = (axis: Axis, d: number, unit: string, label: string, word: string) => (
    <Button
      key={`${axis}${d}`}
      size="lg"
      variant="outline"
      fontSize={`${FS + 1}px`}
      px="4px"
      minW={0}
      disabled={!canMove}
      onClick={() => void a.jog(axis, d)}
      aria-label={`${label} ${d > 0 ? "plus" : "minus"} ${Math.abs(d)} ${word}`}
    >
      {d > 0 ? "+" : "−"}
      {Math.abs(d)}
      {unit}
    </Button>
  );
  const head = (t: string) => (
    <Text gridColumn="1 / -1" fontSize={`${FS}px`} color="inkMuted" mt="4px">
      {t}
    </Text>
  );
  return (
    <Card title="Jog" flexShrink={0}>
      {!connected || fault ? (
        <Text fontSize={`${FS}px`} color="inkMuted" mb="12px" lineHeight="1.4">
          {fault ? "Clear the fault to jog." : "Connect to jog the axes."}
        </Text>
      ) : null}
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="8px">
        {head("Advance, mm")}
        {[-10, -1, 1, 10].map((d) => step("adv", d, "", "Advance", "millimetres"))}
        {head("Rotate, degrees")}
        {[-45, -5, 5, 45].map((d) => step("rot", d, "°", "Rotate", "degrees"))}
        {head("Press, 0.5 mm steps")}
        <Button gridColumn="span 2" size="lg" variant="outline" fontSize={`${FS}px`} px="6px" disabled={!canMove} onClick={() => void a.jog("press", 0.5)}>
          <ArrowDownToLine aria-hidden /> In
        </Button>
        <Button gridColumn="span 2" size="lg" variant="outline" fontSize={`${FS}px`} px="6px" disabled={!canMove} onClick={() => void a.jog("press", -0.5)}>
          <ArrowUpFromLine aria-hidden /> Out
        </Button>
      </Grid>
    </Card>
  );
}

// ---------- test press ----------
function TestPressCard() {
  const { canMove, busy } = useDevice();
  const { testPress, limits } = useApp(useShallow((s) => ({ testPress: s.testPress, limits: s.settings.limits })));
  const a = useApp.getState();
  const running = !!testPress?.running;

  const { curves, fit } = useMemo(() => {
    if (!testPress || testPress.samples.length < 2)
      return {
        curves: [
          {
            points: [] as { p: number; f: number }[],
            emphasis: "current" as const,
          },
        ],
        fit: null,
      };
    const contact = testPress.running ? (testPress.samples.find((s) => s.f > 0.05)?.d ?? 0) : testPress.contactDepth;
    const points = curvePoints(testPress.samples, contact);
    return {
      curves: [{ points, emphasis: "current" as const }],
      fit: testPress.running ? null : fitCurve(points),
    };
  }, [testPress]);

  const peakAt = useMemo(() => {
    const pts = curves[0].points;
    if (!pts.length) return null;
    return pts.reduce((m, p) => (p.f > m.f ? p : m), pts[0]);
  }, [curves]);

  const runButton = (
    <Button size="lg" fontSize={`${FS}px`} variant="solid" disabled={!canMove} loading={running || busy === "test-press"} loadingText="Pressing…" onClick={() => void a.runTestPress()}>
      <Activity aria-hidden /> {testPress ? "Run again" : "Run test press"}
    </Button>
  );

  return (
    <Card title="Test press" flexShrink={0}>
      {!testPress ? (
        <Empty icon={Activity} text={`One press here checks the probe and load cell. It stops at ${limits.maxDepth}\u00a0mm or ${limits.maxForce}\u00a0N, whichever comes first.`}>
          {runButton}
        </Empty>
      ) : (
        <>
          <Flex gap="16px" fontSize={`${FS}px`} color="inkMuted" align="center" mb="6px" wrap="wrap">
            <Flex align="center" gap="6px">
              <Box w="22px" h="3px" bg="accent" borderRadius="2px" /> this press
            </Flex>
            <Flex align="center" gap="6px">
              <Box w="22px" h="0" borderTop="2px dotted" borderColor="ink" /> fit
            </Flex>
            <Flex align="center" gap="6px">
              <Box w="22px" h="0" borderTop="2px dashed" borderColor="ink" /> limits
            </Flex>
          </Flex>
          <Box h="260px">
            <ForceChart curves={curves} limits={limits} fs={FS} fit={fit} readout ariaLabel="Test press: force against depth past contact, with the fitted line and the force and depth limits" />
          </Box>
          <Box mt="14px">
            <FitReadout fit={fit} peak={running ? undefined : testPress.peakForce} fs={FS} columns={2} />
          </Box>
          <Box mt="14px" pt="14px" borderTopWidth="1px" borderColor="line" fontSize={`${FS}px`} lineHeight="1.4">
            {running ? (
              <Text color="inkMuted">Pressing… the fit appears when the press ends.</Text>
            ) : (
              <>
                <Text>
                  <Text as="span" fontWeight="650">
                    {testPress.hitLimit === "force" ? "Force limit" : testPress.hitLimit === "depth" ? "Depth limit" : "No limit"}
                  </Text>{" "}
                  {testPress.hitLimit ? `reached first (${testPress.hitLimit === "force" ? `${limits.maxForce} N` : `${limits.maxDepth} mm`}).` : "reached."}
                </Text>
                {peakAt && (
                  <Text color="inkMuted">
                    Peak {peakAt.f.toFixed(2)} N at {peakAt.p.toFixed(2)} mm past contact.
                  </Text>
                )}
              </>
            )}
          </Box>
          <Box mt="14px">{runButton}</Box>
        </>
      )}
    </Card>
  );
}
