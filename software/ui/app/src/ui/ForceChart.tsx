// Force–depth curve (uPlot): current press in the accent colour, earlier ones faded, limits as dashed lines.
// Optional fit overlay (from 03 Bench): the shaded fit window and the fitted line through it.
import { useEffect, useMemo, useRef } from "react";
import { Box } from "@chakra-ui/react";
import uPlot from "uplot";
import { FONT, usePalette, type Palette } from "../theme";

export type Curve = { points: { p: number; f: number }[]; emphasis: "current" | "past" | "alt" };
export type FitOverlay = { d0: number; d1: number; k: number; intercept: number };

type Props = {
  curves: Curve[];
  limits: { maxDepth: number; maxForce: number };
  fs?: number;
  ariaLabel?: string;
  /** Show a hover readout (d, F) in the top-right. */
  readout?: boolean;
  fit?: FitOverlay | null;
};

const style = (P: Palette): Record<Curve["emphasis"], { stroke: string; width: number; dash?: number[] }> => ({
  current: { stroke: P.accent, width: 3 },
  alt: { stroke: P.inkMuted, width: 2, dash: [8, 5] },
  past: { stroke: P.pastCurve, width: 2 },
});

/** The label stays inside the plot area. */
function x1Fits(cx: number, w: number, u: uPlot) {
  return cx - w / 2 >= u.bbox.left && cx + w / 2 <= u.bbox.left + u.bbox.width;
}

/** Union of x values so curves with their own sample positions share one aligned table (gaps spanned). */
function align(curves: Curve[]): uPlot.AlignedData {
  const xs = new Set<number>();
  for (const c of curves) for (const pt of c.points) xs.add(pt.p);
  const x = [...xs].sort((a, b) => a - b);
  const idx = new Map(x.map((v, i) => [v, i]));
  const ys = curves.map((c) => {
    const col: (number | null)[] = new Array(x.length).fill(null);
    for (const pt of c.points) col[idx.get(pt.p)!] = pt.f;
    return col;
  });
  return [x, ...ys] as uPlot.AlignedData;
}

export function ForceChart({ curves, limits, fs = 18, ariaLabel, readout, fit }: Props) {
  const P = usePalette();
  const wrap = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const limRef = useRef(limits);
  limRef.current = limits;
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const sig = curves.map((c) => c.emphasis).join(",");
  const data = useMemo(() => align(curves), [curves]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const font = `500 ${fs}px ${FONT}`;
    const axis = (label: string): uPlot.Axis => ({
      label,
      stroke: P.inkMuted,
      font,
      labelFont: font,
      labelSize: fs + 10,
      size: fs * 2.6,
      grid: { stroke: P.chartGrid, width: 1 },
      ticks: { stroke: P.chartTick, width: 1, size: 6 },
    });
    const S = style(P);
    const opts: uPlot.Options = {
      width: el.clientWidth || 400,
      height: el.clientHeight || 260,
      pxAlign: 0,
      legend: { show: false },
      cursor: { show: !!readout, x: !!readout, y: false, points: { show: false }, drag: { x: false, y: false } },
      scales: {
        x: { time: false, range: [-0.6, Math.max(4.6, limRef.current.maxDepth + 0.6)] },
        y: { range: [-0.2, Math.max(4.6, limRef.current.maxForce + 0.6)] },
      },
      axes: [axis("depth past contact (mm)"), { ...axis("force (nominal N)"), size: fs * 2.2 }],
      series: [{}, ...curves.map((c) => ({ ...S[c.emphasis], spanGaps: true, points: { show: false } }))],
      hooks: {
        drawAxes: [
          (u) => {
            const F = fitRef.current;
            if (!F) return;
            const ctx = u.ctx;
            const { top, height } = u.bbox;
            const x0 = u.valToPos(F.d0, "x", true);
            const x1 = u.valToPos(F.d1, "x", true);
            ctx.save();
            ctx.fillStyle = P.chartGrid;
            ctx.fillRect(x0, top, x1 - x0, height);
            ctx.restore();
          },
        ],
        draw: [
          (u) => {
            const ctx = u.ctx;
            const pr = devicePixelRatio || 1;
            const L = limRef.current;
            const { left, top, width, height } = u.bbox;
            ctx.save();
            ctx.strokeStyle = P.ink;
            ctx.lineWidth = 2 * pr;
            ctx.setLineDash([8 * pr, 6 * pr]);
            const xL = u.valToPos(L.maxDepth, "x", true);
            const yL = u.valToPos(L.maxForce, "y", true);
            ctx.beginPath();
            ctx.moveTo(xL, top);
            ctx.lineTo(xL, top + height);
            ctx.moveTo(left, yL);
            ctx.lineTo(left + width, yL);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = P.ink;
            ctx.font = `600 ${fs * pr}px ${FONT}`;
            ctx.textBaseline = "bottom";
            ctx.textAlign = "left";
            ctx.fillText(`${L.maxForce} N limit`, left + 8 * pr, yL - 4 * pr);
            ctx.textAlign = "right";
            ctx.fillText(`${L.maxDepth} mm limit`, xL - 6 * pr, top + height - 4 * pr);
            const F = fitRef.current;
            if (F) {
              // Fitted line across the window, slightly extended, drawn over the curves.
              const a = F.d0 - 0.25;
              const b = F.d1 + 0.25;
              ctx.strokeStyle = P.ink;
              ctx.lineWidth = 2 * pr;
              ctx.setLineDash([2 * pr, 4 * pr]);
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(u.valToPos(a, "x", true), u.valToPos(F.k * a + F.intercept, "y", true));
              ctx.lineTo(u.valToPos(b, "x", true), u.valToPos(F.k * b + F.intercept, "y", true));
              ctx.stroke();
              ctx.setLineDash([]);
              // "fit window" label: bottom of the window, else top, else skipped, never over another label.
              ctx.font = `500 ${(fs - 2) * pr}px ${FONT}`;
              const lbl = "fit window";
              const lw = ctx.measureText(lbl).width;
              const lh = (fs - 2) * pr;
              const cx = (u.valToPos(F.d0, "x", true) + u.valToPos(F.d1, "x", true)) / 2;
              ctx.font = `600 ${fs * pr}px ${FONT}`;
              const mmL = xL - 6 * pr - ctx.measureText(`${L.maxDepth} mm limit`).width;
              const nR = left + 8 * pr + ctx.measureText(`${L.maxForce} N limit`).width;
              const hit = (x0: number, y0: number, x1: number, y1: number, b: [number, number, number, number]) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1];
              const mmBox: [number, number, number, number] = [mmL - 6 * pr, top + height - 4 * pr - fs * pr, xL, top + height];
              const nBox: [number, number, number, number] = [left, yL - 4 * pr - fs * pr, nR + 6 * pr, yL];
              const spots = [top + height - 6 * pr - lh, yL + 6 * pr]; // bottom of the window, else just under the force limit line
              const y = spots.find((yy) => !hit(cx - lw / 2, yy, cx + lw / 2, yy + lh, mmBox) && !hit(cx - lw / 2, yy, cx + lw / 2, yy + lh, nBox));
              if (y !== undefined && x1Fits(cx, lw, u)) {
                ctx.font = `500 ${(fs - 2) * pr}px ${FONT}`;
                ctx.fillStyle = P.inkMuted;
                ctx.textAlign = "center";
                ctx.textBaseline = "top";
                ctx.fillText(lbl, cx, y);
              }
            }
            ctx.restore();
          },
        ],
        setCursor: [
          (u) => {
            if (!readRef.current) return;
            const i = u.cursor.idx;
            if (i == null) {
              readRef.current.textContent = "";
              return;
            }
            const x = u.data[0][i];
            const ys = u.data.slice(1).map((s) => s[i]).filter((v): v is number => v != null);
            readRef.current.textContent = ys.length ? `${x.toFixed(2)} mm, ${ys[ys.length - 1].toFixed(2)} N` : "";
          },
        ],
      },
    };
    const u = new uPlot(opts, data, el);
    plot.current = u;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.floor(e.contentRect.width);
      const h = Math.floor(e.contentRect.height);
      if (w > 0 && h > 0) u.setSize({ width: w, height: h });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
    };
    // Rebuild when the series layout or theme changes; data updates go through setData.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, fs, readout, P]);

  useEffect(() => {
    plot.current?.setData(data, true);
  }, [data]);
  useEffect(() => {
    plot.current?.redraw(false, false);
  }, [fit]);

  return (
    <Box position="relative" w="100%" h="100%" minH={0}>
      <Box ref={wrap} position="absolute" inset={0} role="img" aria-label={ariaLabel ?? "Force against depth past contact, with the force and depth limits as dashed lines"} />
      {readout && <Box ref={readRef} position="absolute" top="4px" right="8px" fontSize={`${fs}px`} color="ink" pointerEvents="none" aria-live="off" />}
    </Box>
  );
}

/** k, R², noise and peak force under a curve (03 Bench readouts). */
export function FitReadout({ fit, peak, fs = 18, columns = 4 }: { fit: { k: number; r2: number; noise: number } | null; peak?: number; fs?: number; columns?: 2 | 4 }) {
  const cell = (v: string, l: string) => (
    <Box minW={0}>
      <Box className="disp" fontSize={`${fs * 1.9}px`}>
        {v}
      </Box>
      <Box fontSize={`${fs}px`} color="inkMuted" lineHeight="1.25" mt="2px">
        {l}
      </Box>
    </Box>
  );
  return (
    <Box display="grid" gridTemplateColumns={`repeat(${columns}, minmax(0, 1fr))`} columnGap="12px" rowGap="10px">
      {cell(fit ? fit.k.toFixed(2) : "–", "k, nominal N/mm")}
      {cell(fit && Number.isFinite(fit.r2) ? fit.r2.toFixed(3) : "–", "R² of fit")}
      {cell(fit ? fit.noise.toFixed(3) : "–", "noise, N rms")}
      {cell(peak !== undefined && Number.isFinite(peak) ? peak.toFixed(2) : "–", "peak, nominal N")}
    </Box>
  );
}
