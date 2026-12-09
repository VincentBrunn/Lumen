// The unrolled map and its wrap onto the cylinder, shared by every concept so all draw the same map.
import { cellRect, cylinderPoint, isFullTurn, WALL_RADIUS_MM } from "./geometry";
import { COLORMAPS, onColor, relColor, type ColormapId } from "./colormap";
import { POCKETS } from "./phantom";
import { stepFor } from "./planner";
import type { Finding, Grid, PassKind, Press, Region, StiffClass } from "./types";

export type MapCell = {
  id: number;
  x: number;
  theta: number;
  x0: number;
  x1: number;
  th0: number;
  th1: number;
  rel: number;
  cls: StiffClass;
  pass: PassKind;
};

/** Cells to draw, coarse first so finer cells paint over them. */
export function unrollCells(run: { presses: Press[]; grid: Grid }): MapCell[] {
  const cells = run.presses
    .filter((p) => p.pass !== "calib")
    .map((p) => {
      const r = cellRect(p.x, p.theta, stepFor(p.pass, run.grid));
      return { id: p.id, x: p.x, theta: p.theta, ...r, rel: p.relStiffness ?? 1, cls: p.cls ?? "normal", pass: p.pass };
    });
  return cells.toSorted((a, b) => (a.pass === "coarse" ? 0 : 1) - (b.pass === "coarse" ? 0 : 1) || a.id - b.id);
}

/** Cell corners on the cylinder wall (for 3D meshes that don't use a texture). */
export function cellsOnSurface(cells: MapCell[], r = WALL_RADIUS_MM) {
  return cells.map((c) => ({
    cell: c,
    corners: [cylinderPoint(c.x0, c.th0, r), cylinderPoint(c.x1, c.th0, r), cylinderPoint(c.x1, c.th1, r), cylinderPoint(c.x0, c.th1, r)],
  }));
}

/** Find the cell under an unrolled (x, theta) coordinate; finest wins. */
export function cellAt(cells: MapCell[], x: number, theta: number): MapCell | undefined {
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i];
    const th = [theta, theta + 360, theta - 360].find((t) => t >= c.th0 && t <= c.th1);
    if (x >= c.x0 && x <= c.x1 && th !== undefined) return c;
  }
  return undefined;
}

export type MapStyle = {
  colormap: ColormapId;
  /** Background of the plot area (unscanned wall). */
  background: string;
  /** Faint grid lines; null to omit. */
  gridColor: string | null;
  /** Cell border (separates cells; also shows coarse vs fine). */
  cellBorder: string | null;
  /** Draw + / − glyphs on stiffer / softer cells so colour never carries meaning alone. */
  glyphs: boolean;
  /** Outline and number findings. */
  findingStroke: string | null;
  /** Show pocket circles and numbers. */
  pockets: boolean;
  pocketStroke: string;
  /** Probe marker colour; null hides it. */
  probeColor: string | null;
  font: string;
  /** Theta axis direction: up = 0° at bottom. */
  thetaUp: boolean;
};

export const DEFAULT_MAP_STYLE: MapStyle = {
  colormap: "PuOr",
  background: "#e9ecef",
  gridColor: "rgba(0,0,0,0.08)",
  cellBorder: "rgba(255,255,255,0.65)",
  glyphs: true,
  findingStroke: "#111111",
  pockets: false,
  pocketStroke: "#111111",
  probeColor: "#111111",
  font: "600 14px system-ui, sans-serif",
  thetaUp: true,
};

export type MapView = { region: Region; width: number; height: number };

/** Map data coords to pixel coords for a view. */
export function viewTransform(view: MapView, thetaUp = true) {
  const { region, width, height } = view;
  const sx = width / (region.x1 - region.x0);
  const sth = height / (region.th1 - region.th0);
  return {
    px: (x: number) => (x - region.x0) * sx,
    py: (th: number) => (thetaUp ? height - (th - region.th0) * sth : (th - region.th0) * sth),
    /** Inverse: pixel → data. */
    toData: (px: number, py: number) => ({
      x: region.x0 + px / sx,
      theta: thetaUp ? region.th0 + (height - py) / sth : region.th0 + py / sth,
    }),
    sx,
    sth,
  };
}

/** Theta shifts to draw so cells near 0/360 appear on both edges of a full-turn view. */
const shiftsFor = (region: Region) => (isFullTurn(region) ? [-360, 0, 360] : [0]);

export type DrawOptions = {
  view: MapView;
  cells: MapCell[];
  style?: Partial<MapStyle>;
  findings?: Finding[];
  probe?: { x: number; theta: number } | null;
  /** Highlight one cell (selected). */
  selectedId?: number | null;
  /** Planned-but-not-done points, drawn as faint dots. */
  pending?: { x: number; theta: number }[];
  pixelRatio?: number;
};

/** Draw the unrolled map's plot area into a 2D canvas context. Axes and labels are the concept's job. */
export function drawUnrolledMap(ctx: CanvasRenderingContext2D, o: DrawOptions) {
  const s = { ...DEFAULT_MAP_STYLE, ...o.style };
  const { view } = o;
  const T = viewTransform(view, s.thetaUp);
  const pr = o.pixelRatio ?? 1;
  ctx.save();
  ctx.scale(pr, pr);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = s.background;
  ctx.fillRect(0, 0, view.width, view.height);

  if (s.gridColor) {
    ctx.strokeStyle = s.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(view.region.x0 / 10) * 10; x <= view.region.x1; x += 10) {
      ctx.moveTo(Math.round(T.px(x)) + 0.5, 0);
      ctx.lineTo(Math.round(T.px(x)) + 0.5, view.height);
    }
    for (let th = Math.ceil(view.region.th0 / 15) * 15; th <= view.region.th1; th += 15) {
      ctx.moveTo(0, Math.round(T.py(th)) + 0.5);
      ctx.lineTo(view.width, Math.round(T.py(th)) + 0.5);
    }
    ctx.stroke();
  }

  if (o.pending?.length) {
    // One path for all planned points: a full raster has thousands.
    ctx.fillStyle = s.gridColor ?? "rgba(0,0,0,0.15)";
    ctx.beginPath();
    for (const p of o.pending)
      for (const sh of shiftsFor(view.region)) {
        const y = T.py(p.theta + sh);
        if (y < -2 || y > view.height + 2) continue;
        ctx.rect(T.px(p.x) - 1.5, y - 1.5, 3, 3);
      }
    ctx.fill();
  }

  const glyphSize = Math.max(6, Math.min(T.sx * 5, Math.abs(T.sth) * 5) * 0.55);
  for (const c of o.cells) {
    const col = relColor(c.rel, s.colormap);
    for (const sh of shiftsFor(view.region)) {
      const x0 = T.px(c.x0);
      const x1 = T.px(c.x1);
      const y0 = T.py(c.th0 + sh);
      const y1 = T.py(c.th1 + sh);
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      if (rx > view.width || ry > view.height || rx + rw < 0 || ry + rh < 0) continue;
      ctx.fillStyle = col;
      ctx.fillRect(rx, ry, rw, rh);
      if (s.cellBorder) {
        ctx.strokeStyle = s.cellBorder;
        ctx.lineWidth = c.pass === "coarse" ? 1.5 : 0.75;
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      }
      if (s.glyphs && c.cls !== "normal") {
        const g = Math.min(glyphSize, rw * 0.6, rh * 0.6);
        const cx = rx + rw / 2;
        const cy = ry + rh / 2;
        ctx.strokeStyle = onColor(col);
        ctx.lineWidth = Math.max(1.5, g / 5);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx - g / 2, cy);
        ctx.lineTo(cx + g / 2, cy);
        if (c.cls === "stiffer") {
          ctx.moveTo(cx, cy - g / 2);
          ctx.lineTo(cx, cy + g / 2);
        }
        ctx.stroke();
      }
      if (o.selectedId === c.id) {
        ctx.strokeStyle = s.probeColor ?? "#000";
        ctx.lineWidth = 3;
        ctx.strokeRect(rx + 1.5, ry + 1.5, rw - 3, rh - 3);
      }
    }
  }

  if (s.pockets) {
    ctx.strokeStyle = s.pocketStroke;
    ctx.fillStyle = s.pocketStroke;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.font = s.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of POCKETS)
      for (const sh of shiftsFor(view.region)) {
        const cx = T.px(p.x);
        const cy = T.py(p.theta + sh);
        const rx = (p.diameter / 2) * T.sx;
        const ry = ((p.diameter / 2 / WALL_RADIUS_MM) * (180 / Math.PI)) * Math.abs(T.sth);
        if (cx + rx < 0 || cx - rx > view.width || cy + ry < 0 || cy - ry > view.height) continue;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillText(String(p.id), cx, cy - ry - 10);
      }
    ctx.setLineDash([]);
  }

  if (s.findingStroke && o.findings) {
    ctx.strokeStyle = s.findingStroke;
    ctx.lineWidth = 2.5;
    for (const f of o.findings)
      for (const sh of shiftsFor(view.region)) {
        const cx = T.px(f.x);
        const cy = T.py(f.theta + sh);
        const rx = (f.extentX / 2) * T.sx + 4;
        const ry = (f.extentTheta / 2) * Math.abs(T.sth) + 4;
        if (cx + rx < 0 || cx - rx > view.width || cy + ry < 0 || cy - ry > view.height) continue;
        ctx.setLineDash(f.cls === "softer" ? [6, 4] : []);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    ctx.setLineDash([]);
  }

  if (s.probeColor && o.probe) {
    const cx = T.px(o.probe.x);
    for (const sh of shiftsFor(view.region)) {
      const cy = T.py(o.probe.theta + sh);
      if (cy < -20 || cy > view.height + 20) continue;
      ctx.strokeStyle = s.probeColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.moveTo(cx - 19, cy);
      ctx.lineTo(cx - 6, cy);
      ctx.moveTo(cx + 6, cy);
      ctx.lineTo(cx + 19, cy);
      ctx.moveTo(cx, cy - 19);
      ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6);
      ctx.lineTo(cx, cy + 19);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Texture for the 3D tube: full wall 0–150 mm × 0–360°, image u = theta (0→360 left→right),
 * v = x (x = 150 at the top). Pair with `TubeMesh` in `@pm/core/three`.
 */
export function drawTubeTexture(
  canvas: HTMLCanvasElement,
  cells: MapCell[],
  style: Partial<MapStyle> = {},
  findings?: Finding[],
  width = 1024,
  height = 512,
) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  // Draw with the standard renderer into a rotated frame: x → vertical (up), theta → horizontal.
  const s = { ...DEFAULT_MAP_STYLE, ...style };
  ctx.save();
  ctx.translate(0, height);
  ctx.rotate(-Math.PI / 2);
  // In the rotated frame, "width" runs up the image (x) and "height" runs right (theta).
  drawUnrolledMap(ctx, {
    view: { region: { x0: 0, x1: 150, th0: 0, th1: 360 }, width: height, height: width },
    cells,
    findings,
    style: { ...s, thetaUp: false, probeColor: null, glyphs: s.glyphs },
  });
  ctx.restore();
}

export const COLORMAP_IDS = Object.keys(COLORMAPS) as ColormapId[];
export { POCKETS };
