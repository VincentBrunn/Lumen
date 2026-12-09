// Demo: the live walk-through for the room. Connect, home each axis, click anywhere on the unrolled wall to
// drive there, extend and retract the tip. Every sensor sits on the right in large type for a projector.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Box, Button, Flex, Grid, Text } from "@chakra-ui/react";
import { ArrowDownToLine, ArrowUpFromLine, Bluetooth, Home, OctagonX, Unplug } from "lucide-react";
import { MM_PER_COUNT, wrapDeg, type BleStatus } from "@pm/core";
import { getDevice, useApp, useShallow } from "@pm/core/react";
import { Big, Card, Label, StatusChip } from "../ui/hud";
import { usePalette } from "../theme";

const FS = 20;
const MAG: Record<string, string> = { o: "magnet ok", w: "magnet weak", s: "magnet too strong", n: "no magnet", "-": "encoder not answering", "?": "status unreadable" };

/** The board's raw status line while the Bluetooth source is active (null on the simulator). */
function useBleRaw(): BleStatus | null {
  const kind = useApp((s) => s.sourceKind);
  const link = useApp((s) => s.status.link);
  const [raw, setRaw] = useState<BleStatus | null>(null);
  useEffect(() => {
    const dev = getDevice();
    if (kind !== "device" || !dev) return setRaw(null);
    setRaw(dev.view.getState().raw);
    return dev.view.subscribe((v) => setRaw(v.raw));
  }, [kind, link]);
  return kind === "device" ? raw : null;
}

export function DemoScreen() {
  return (
    <Flex position="absolute" inset={0} p="20px" gap="20px" justify="space-between" pointerEvents="none">
      <Flex direction="column" gap="16px" w="clamp(420px, 30vw, 560px)" flexShrink={0} minH={0}>
        <Controls />
        <Wall />
      </Flex>
      <Flex direction="column" w="clamp(340px, 22vw, 440px)" flexShrink={0} minH={0}>
        <Sensors />
      </Flex>
    </Flex>
  );
}

// ---------- controls ----------
function Controls() {
  const { status, busy, sourceKind } = useApp(useShallow((s) => ({ status: s.status, busy: s.busy, sourceKind: s.sourceKind })));
  const a = useApp.getState();
  const connected = status.link === "connected";
  const idle = connected && !busy && status.state !== "homing" && status.state !== "moving" && status.state !== "pressing";
  const big = { size: "lg" as const, fontSize: `${FS}px`, h: "56px", px: "12px", minW: 0 };
  const connectBle = () => {
    a.setSourceKind("device");
    void a.connect();
  };
  return (
    <Card flexShrink={0}>
      <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="10px">
        {!connected ? (
          <>
            <Button {...big} variant="solid" loading={busy === "connecting"} loadingText="Choose PalpMapper…" onClick={connectBle}>
              <Bluetooth aria-hidden /> Connect
            </Button>
            <Button {...big} variant="outline" disabled={busy === "connecting"} onClick={() => (a.setSourceKind("simulator"), void a.connect())}>
              Simulator
            </Button>
          </>
        ) : (
          <Button {...big} variant="outline" onClick={() => void a.disconnect()}>
            <Unplug aria-hidden /> {sourceKind === "device" ? "Disconnect" : "Leave simulator"}
          </Button>
        )}
        <Button {...big} variant={status.homed.adv ? "outline" : "solid"} disabled={!idle} loading={busy === "homing" && !status.homed.adv} onClick={() => void a.homeAxes(["adv"])}>
          <Home aria-hidden /> Home advance
        </Button>
        <Button {...big} variant={status.homed.rot ? "outline" : "solid"} disabled={!idle} loading={busy === "homing" && status.homed.adv && !status.homed.rot} onClick={() => void a.homeAxes(["rot"])}>
          <Home aria-hidden /> Home rotation
        </Button>
        <Button {...big} variant="solid" disabled={!idle} loading={busy === "extending"} onClick={() => void a.extend()}>
          <ArrowDownToLine aria-hidden /> Extend
        </Button>
        <Button {...big} variant="outline" disabled={!idle} onClick={() => void a.retract()}>
          <ArrowUpFromLine aria-hidden /> Retract
        </Button>
        <Button {...big} gridColumn={connected ? undefined : "1 / -1"} bg="fault" color="white" _hover={{ opacity: 0.9 }} disabled={!connected} onClick={() => void a.stopAll()}>
          <OctagonX aria-hidden /> Stop
        </Button>
      </Grid>
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="8px" mt="10px">
        {[
          ["−10 mm", () => a.jog("adv", -10)],
          ["+10 mm", () => a.jog("adv", 10)],
          ["−45°", () => a.jog("rot", -45)],
          ["+45°", () => a.jog("rot", 45)],
        ].map(([label, fn]) => (
          <Button key={label as string} size="lg" fontSize={`${FS}px`} variant="outline" disabled={!idle} onClick={() => void (fn as () => Promise<void>)()}>
            {label as string}
          </Button>
        ))}
      </Grid>
      <LastError />
    </Card>
  );
}

function LastError() {
  const err = useApp((s) => s.lastError);
  if (!err) return null;
  return (
    <Flex mt="12px" gap="12px" align="center">
      <StatusChip kind="fault" size={18}>
        Board
      </StatusChip>
      <Text fontSize={`${FS}px`}>{err}</Text>
    </Flex>
  );
}

// ---------- click-to-move wall ----------
const W = 600;
const H = 600;
const L = 86;
const R = 20;
const T = 20;
const B = 64;
const px = (x: number) => L + (x / 150) * (W - L - R);
const py = (th: number) => T + (1 - th / 360) * (H - T - B);

function Wall() {
  const P = usePalette();
  const { status, busy } = useApp(useShallow((s) => ({ status: s.status, busy: s.busy })));
  const a = useApp.getState();
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ x: number; th: number } | null>(null);
  const [target, setTarget] = useState<{ x: number; th: number } | null>(null);
  const connected = status.link === "connected";
  const homed = status.homed.adv && status.homed.rot;
  const can = connected && homed && !busy && status.state === "idle";

  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const x = Math.round(Math.min(150, Math.max(0, ((p.x - L) / (W - L - R)) * 150)));
    const th = (Math.round(Math.min(360, Math.max(0, (1 - (p.y - T) / (H - T - B)) * 360)) / 5) * 5) % 360;
    return p.x < L - 10 || p.y > H - B + 10 ? null : { x, th };
  };
  useEffect(() => {
    if (!busy && target && Math.abs(status.x - target.x) < 0.2 && Math.abs(wrapDeg(status.theta - target.th + 180) - 180) < 0.5) setTarget(null);
  }, [busy, status.x, status.theta, target]);

  const hint = !connected ? "Connect first." : !homed ? "Home both axes, then click to drive there." : "Click to drive there. 0° is where rotation homes.";
  return (
    <Card flex="1" minH={0} display="flex" flexDirection="column" title="Go to">
      <Text fontSize={`${FS - 2}px`} color="inkMuted" mt="-6px" mb="6px">
        {hint}
      </Text>
      <Box flex="1" minH={0}>
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Unrolled tube wall, 0 to 150 mm across and 0 to 360° up. Click to move the probe."
          style={{ display: "block", cursor: can ? "crosshair" : "not-allowed" }}
          onMouseMove={(e) => setHover(can ? pick(e) : null)}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => {
            const p = can ? pick(e) : null;
            if (!p) return;
            setTarget(p);
            void a.goTo(p.x, p.th);
          }}
        >
          <rect x={px(0)} y={py(360)} width={px(150) - px(0)} height={py(0) - py(360)} fill={P.raised} stroke={P.edge} strokeWidth={1.5} rx={6} />
          {[25, 50, 75, 100, 125].map((x) => (
            <line key={x} x1={px(x)} x2={px(x)} y1={py(0)} y2={py(360)} stroke={P.line} strokeWidth={1} />
          ))}
          {[45, 90, 135, 180, 225, 270, 315].map((t) => (
            <line key={t} x1={px(0)} x2={px(150)} y1={py(t)} y2={py(t)} stroke={P.line} strokeWidth={t % 90 ? 1 : 2} />
          ))}
          {[0, 50, 100, 150].map((x, i) => (
            <text key={x} x={px(x)} y={H - 26} textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"} style={{ fontSize: 26 }} fill={P.inkMuted}>
              {x}
              {i === 3 ? " mm" : ""}
            </text>
          ))}
          {[0, 90, 180, 270, 360].map((t) => (
            <text key={t} x={L - 10} y={py(t) + 8} textAnchor="end" style={{ fontSize: 26 }} fill={P.inkMuted}>
              {t}°
            </text>
          ))}
          {hover && (
            <g pointerEvents="none">
              <line x1={px(hover.x)} x2={px(hover.x)} y1={py(0)} y2={py(360)} stroke={P.inkMuted} strokeDasharray="6 6" />
              <line x1={px(0)} x2={px(150)} y1={py(hover.th)} y2={py(hover.th)} stroke={P.inkMuted} strokeDasharray="6 6" />
              <text x={Math.min(px(hover.x) + 12, W - 250)} y={Math.max(py(hover.th) - 12, 40)} style={{ fontSize: 28 }} fontWeight={600} fill={P.ink}>
                {hover.x} mm, {hover.th}°
              </text>
            </g>
          )}
          {target && (
            <g pointerEvents="none">
              <circle cx={px(target.x)} cy={py(target.th)} r={22} fill="none" stroke={P.ink} strokeWidth={3} strokeDasharray="5 5" />
            </g>
          )}
          {connected && (
            <g pointerEvents="none">
              <circle cx={px(status.x)} cy={py(wrapDeg(status.theta))} r={14} fill={P.accent} stroke={P.surface} strokeWidth={4} />
            </g>
          )}
        </svg>
      </Box>
    </Card>
  );
}

// ---------- sensors ----------
function Reading({ name, value, unit, foot }: { name: string; value: string; unit?: string; foot?: string }) {
  return (
    <Box py="8px" borderBottomWidth="1px" borderColor="line" _last={{ borderBottomWidth: 0 }}>
      <Label size={FS - 2}>{name}</Label>
      <Flex align="baseline" gap="10px" mt="2px">
        <Big size="clamp(32px, 2.4vw, 56px)">{value}</Big>
        {unit && (
          <Text fontSize="24px" color="inkMuted" whiteSpace="nowrap">
            {unit}
          </Text>
        )}
      </Flex>
      {foot && (
        <Text fontSize={`${FS - 2}px`} color="inkMuted" mt="2px">
          {foot}
        </Text>
      )}
    </Box>
  );
}

function Sensors() {
  const status = useApp((s) => s.status);
  const raw = useBleRaw();
  const on = status.link === "connected";
  const dash = "–";
  const tipMm = raw ? (raw.tip !== null ? raw.tip * MM_PER_COUNT : null) : status.depth;
  const maxMm = raw?.tipMax !== undefined ? raw.tipMax * MM_PER_COUNT : null;
  return (
    <Card overflowY="auto" title="Sensors" aside={on ? <Text fontSize={`${FS}px`} color="inkMuted">{raw ? "live from the board" : "simulated"}</Text> : null}>
      <Reading name="Advance" value={on ? status.x.toFixed(1) : dash} unit="mm" foot={on ? (status.homed.adv ? "homed" : "not homed") : undefined} />
      <Reading
        name="Rotation"
        value={on ? wrapDeg(status.theta).toFixed(0) : dash}
        unit="°"
        foot={on ? `${status.homed.rot ? "homed" : "not homed"}${raw ? ` · net ${raw.rot >= 0 ? "+" : ""}${raw.rot.toFixed(0)}° of ±370°` : ""}` : undefined}
      />
      <Reading
        name="Tip extension"
        value={on && tipMm !== null ? tipMm.toFixed(2) : dash}
        unit="mm"
        foot={raw ? `${raw.tip ?? dash} counts above start${maxMm !== null ? ` · max ${maxMm.toFixed(1)} mm` : ""}` : undefined}
      />
      <Reading
        name="Load cell"
        value={on ? (raw ? (raw.load === null ? "not ready" : raw.load.toLocaleString()) : status.force.toFixed(2)) : dash}
        unit={raw ? "counts" : "N"}
        foot={raw ? "from tare" : on ? "nominal" : undefined}
      />
      <Reading
        name="Encoder"
        value={raw ? (raw.enc >= 0 ? ((raw.enc * 360) / 4096).toFixed(1) : dash) : dash}
        unit="°"
        foot={raw ? MAG[raw.mag] ?? raw.mag : on ? "on the board only" : undefined}
      />
      <Reading name="Servo" value={raw ? (raw.servo ? String(raw.servo) : "off") : dash} unit={raw?.servo ? "µs" : undefined} foot={raw?.servo ? (raw.servo > 1510 ? "driving out" : raw.servo < 1490 ? "driving back" : "holding") : undefined} />
    </Card>
  );
}
