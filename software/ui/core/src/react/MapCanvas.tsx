// Canvas wrapper around drawUnrolledMap: sizes to its container, handles device pixel ratio and clicks.
// Axes, ticks, legend and labels are each concept's job (draw them around this element).
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cellAt, drawUnrolledMap, viewTransform, type MapCell, type MapStyle } from "../map";
import type { Finding, Region } from "../types";

export type MapCanvasProps = {
  cells: MapCell[];
  region: Region;
  style?: Partial<MapStyle>;
  findings?: Finding[];
  probe?: { x: number; theta: number } | null;
  pending?: { x: number; theta: number }[];
  selectedId?: number | null;
  onCellClick?: (cell: MapCell) => void;
  className?: string;
  cssStyle?: CSSProperties;
  ariaLabel?: string;
  /** Reports the plot size and a data→pixel transform, so concepts can draw their own axes. */
  onLayout?: (l: { width: number; height: number; px: (x: number) => number; py: (th: number) => number }) => void;
};

export function MapCanvas(p: MapCanvasProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !size.w || !size.h) return;
    const pr = window.devicePixelRatio || 1;
    c.width = size.w * pr;
    c.height = size.h * pr;
    const ctx = c.getContext("2d")!;
    drawUnrolledMap(ctx, {
      view: { region: p.region, width: size.w, height: size.h },
      cells: p.cells,
      style: p.style,
      findings: p.findings,
      probe: p.probe,
      pending: p.pending,
      selectedId: p.selectedId,
      pixelRatio: pr,
    });
    if (p.onLayout) {
      const T = viewTransform({ region: p.region, width: size.w, height: size.h }, p.style?.thetaUp ?? true);
      p.onLayout({ width: size.w, height: size.h, px: T.px, py: T.py });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, p.cells, p.region, p.style, p.findings, p.probe, p.pending, p.selectedId]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!p.onCellClick) return;
    const r = e.currentTarget.getBoundingClientRect();
    const T = viewTransform({ region: p.region, width: size.w, height: size.h }, p.style?.thetaUp ?? true);
    const d = T.toData(e.clientX - r.left, e.clientY - r.top);
    const c = cellAt(p.cells, d.x, d.theta);
    if (c) p.onCellClick(c);
  };

  return (
    <div ref={wrap} className={p.className} style={{ position: "relative", width: "100%", height: "100%", minWidth: 0, minHeight: 0, ...p.cssStyle }}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={p.ariaLabel ?? "Unrolled stiffness map: axial position (mm) across, angle around the wall (°) up"}
        onClick={onClick}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: p.onCellClick ? "pointer" : "default" }}
      />
    </div>
  );
}
