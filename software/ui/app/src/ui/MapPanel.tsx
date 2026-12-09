// Unrolled map (core MapCanvas) with Bore axes and a berlin legend drawn around it.
import { memo, useCallback, useMemo, useState } from "react";
import { Box, Flex, Text } from "@chakra-ui/react";
import { arcMm, legendGradient, relToT, viewTransform, type Finding, type MapCell, type MapStyle, type Region } from "@pm/core";
import { MapCanvas, useApp } from "@pm/core/react";
import { FONT, useMode, usePalette } from "../theme";
import { useColormap } from "../prefs";

const LEG_TICKS = [0.5, 0.7, 1, 1.5, 2];

function ticks(a: number, b: number, step: number) {
  const out: number[] = [];
  for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

export type MapPanelProps = {
  cells: MapCell[];
  region: Region;
  findings?: Finding[];
  probe?: { x: number; theta: number } | null;
  pending?: { x: number; theta: number }[];
  selectedId?: number | null;
  onCellClick?: (c: MapCell) => void;
  /** Tick/label size in px (Live uses 24). */
  fs?: number;
  legend?: boolean;
  /** Short axis titles for small multiples. */
  compact?: boolean;
  ariaLabel?: string;
};

export const MapPanel = memo(function MapPanel(p: MapPanelProps) {
  const colormap = useColormap();
  const P = usePalette();
  const mode = useMode();
  const showPockets = useApp((s) => s.settings.showPockets);
  const thetaUnits = useApp((s) => s.settings.thetaUnits);
  const fs = p.fs ?? 18;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = useCallback((l: { width: number; height: number }) => {
    setSize((s) => (s.w === l.width && s.h === l.height ? s : { w: l.width, h: l.height }));
  }, []);

  const style = useMemo<Partial<MapStyle>>(
    () => ({
      colormap,
      background: P.unscanned,
      gridColor: P.grid,
      cellBorder: P.cellBorder,
      glyphs: true,
      findingStroke: P.ink,
      pockets: showPockets,
      pocketStroke: P.inkMuted,
      probeColor: mode === "dark" ? P.accent : P.ink,
      font: `600 ${Math.max(16, fs - 4)}px ${FONT}`,
      thetaUp: true,
    }),
    [colormap, showPockets, fs, P, mode],
  );

  const { region } = p;
  const T = size.w ? viewTransform({ region, width: size.w, height: size.h }, true) : null;
  const xSpan = region.x1 - region.x0;
  const thSpan = region.th1 - region.th0;
  const xt = ticks(region.x0, region.x1, xSpan <= 70 ? 10 : 25);
  const tt = ticks(region.th0, region.th1, thSpan <= 100 ? 15 : thSpan <= 200 ? 30 : 90);
  const thLabel = (th: number) => (thetaUnits === "mm" ? arcMm(th).toFixed(0) : `${th}°`);
  const axisW = fs * 3.2;

  return (
    <Flex direction="column" gap="8px" h="100%" minH={0}>
      <Flex flex="1" minH={0} gap="6px">
        <Box position="relative" w={`${axisW}px`} flexShrink={0} aria-hidden>
          {T &&
            tt.map((th) => (
              <Text key={th} position="absolute" right="4px" top={`${T.py(th)}px`} transform="translateY(-50%)" fontSize={`${fs}px`} color="inkMuted" lineHeight="1" whiteSpace="nowrap">
                {thLabel(th)}
              </Text>
            ))}
        </Box>
        <Flex direction="column" flex="1" minW={0} minH={0}>
          <Box flex="1" minH={0} position="relative" borderRadius="6px" overflow="hidden" borderWidth="1px" borderColor="line">
            <MapCanvas
              cells={p.cells}
              region={region}
              findings={p.findings}
              probe={p.probe}
              pending={p.pending}
              selectedId={p.selectedId}
              onCellClick={p.onCellClick}
              style={style}
              onLayout={onLayout}
              ariaLabel={p.ariaLabel}
            />
          </Box>
          <Box position="relative" h={`${fs + 8}px`} flexShrink={0} aria-hidden>
            {T &&
              xt.map((x) => (
                <Text key={x} position="absolute" left={`${T.px(x)}px`} top="6px" transform="translateX(-50%)" fontSize={`${fs}px`} color="inkMuted" lineHeight="1">
                  {x}
                </Text>
              ))}
          </Box>
        </Flex>
      </Flex>
      <Flex justify="space-between" align="center" gap="12px" fontSize={`${fs}px`} color="inkMuted" pl={`${axisW + 6}px`} lineHeight="1.2">
        <Text as="span">↑ {p.compact ? "" : "angle "}θ ({thetaUnits === "mm" ? "mm of arc" : "°"})</Text>
        <Text as="span">{p.compact ? "" : "axial position "}x (mm) →</Text>
      </Flex>
      {p.legend !== false && <Legend fs={fs} />}
    </Flex>
  );
});

export function Legend({ fs = 18, glyphKey = true }: { fs?: number; glyphKey?: boolean }) {
  const colormap = useColormap();
  const grad = useMemo(() => legendGradient(colormap, 32), [colormap]);
  return (
    <Box role="img" aria-label="Legend: relative stiffness, softer 0.5× to stiffer 2×; plus glyph and solid outline mean stiffer, minus glyph and dashed outline mean softer">
      <Flex justify="space-between" fontSize={`${fs}px`} color="ink" fontWeight="600" mb="4px" lineHeight="1.1">
        <span>← softer</span>
        <span>normal 1.0×</span>
        <span>stiffer →</span>
      </Flex>
      <Box position="relative" h={`${Math.round(fs * 0.7)}px`} borderRadius="4px" style={{ background: grad }} borderWidth="1px" borderColor="edge" />
      <Box position="relative" h={`${fs + 6}px`}>
        {LEG_TICKS.map((r) => (
          <Text key={r} position="absolute" left={`${relToT(r) * 100}%`} top="4px" transform="translateX(-50%)" fontSize={`${fs}px`} color="inkMuted" lineHeight="1">
            {r.toFixed(1)}×
          </Text>
        ))}
      </Box>
      {glyphKey && (
        <Flex gap="14px" mt="6px" fontSize={`${fs}px`} color="inkMuted" wrap="wrap" lineHeight="1.2" columnGap="18px">
          <Flex align="center" gap="6px">
            <GlyphSwatch kind="stiffer" s={fs} /> stiffer than normal
          </Flex>
          <Flex align="center" gap="6px">
            <GlyphSwatch kind="softer" s={fs} /> softer than normal
          </Flex>
        </Flex>
      )}
    </Box>
  );
}

function GlyphSwatch({ kind, s }: { kind: "stiffer" | "softer"; s: number }) {
  const w = s * 1.5;
  const ink = usePalette().ink;
  return (
    <svg width={w} height={s} viewBox="0 0 30 20" aria-hidden>
      <ellipse cx="15" cy="10" rx="13" ry="8" fill="none" stroke={ink} strokeWidth="2.2" strokeDasharray={kind === "softer" ? "5 3" : undefined} />
      <path d={kind === "stiffer" ? "M10 10h10M15 5v10" : "M10 10h10"} stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
