// Task 02b B3: report figures, rendered without a browser. SIMULATION ONLY.
// Observable Plot draws each panel into a jsdom document; this file only frames the panels
// (title, simulation badge, legend, caption, source) and writes SVG, then PNG through resvg.
//
// Legibility on a projector (project rule 4): 1,800 px wide, ≥ 21 px text, primary ink for
// values. Colour is never the only cue: every series also has its own symbol and a legend or a
// direct label, and heat-map cells print their value. Palette: the dataviz skill's validated
// categorical slots 1–3 (blue, orange, aqua; all-pairs CVD ΔE ≥ 9.2), status critical for a
// run that is not all correct, which is always also written out in words.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as Plot from "@observablehq/plot";
import { Resvg } from "@resvg/resvg-js";
import { JSDOM } from "jsdom";
import { REGION_ORDER, type Analysis, type Region } from "./analyze";
import { pval } from "./report";

const INK = "#0b0b0b";
const INK2 = "#52514e";
const GRID = "#e1e0d9";
const SURFACE = "#ffffff";
const C1 = "#2a78d6"; // blue
const C2 = "#eb6834"; // orange
const C3 = "#1baf7a"; // aqua
const CRIT = "#d03b3b";
const FONT = "Helvetica, Arial, sans-serif";
const W = 1800;
const PAD = 40;

const doc = new JSDOM("").window.document;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const shortRegion: Record<Region, string> = { full: "Full tube", section: "100 mm section", demo: "Demo sector" };

type Sym = "circle" | "triangle" | "square" | "dash" | "dots" | "bar";
type LegendItem = { label: string; color: string; symbol: Sym };
type Panel = { svg: string; w: number; h: number; title?: string; legend?: LegendItem[] };

/** Run Plot and return a standalone SVG string (no HTML legends, no class-based CSS). */
function plot(o: Plot.PlotOptions): Panel {
  const width = o.width ?? W - 2 * PAD;
  const height = o.height ?? 600;
  const el = Plot.plot({
    ...o,
    width,
    height,
    document: doc,
    style: { fontSize: "22px", fontFamily: FONT, color: INK, background: SURFACE, overflow: "visible" },
  } as Plot.PlotOptions) as unknown as Element;
  if (el.tagName.toLowerCase() !== "svg") throw new Error("figure panels must not use Plot's HTML title/legend/caption");
  el.querySelector("style")?.remove();
  el.setAttribute("font-family", FONT);
  el.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return { svg: el.outerHTML, w: width, h: height };
}

function symbolSvg(s: Sym, x: number, y: number, color: string): string {
  switch (s) {
    case "circle":
      return `<circle cx="${x}" cy="${y}" r="9" fill="${color}"/>`;
    case "triangle":
      return `<path d="M${x},${y - 11}L${x + 10},${y + 7}L${x - 10},${y + 7}Z" fill="${color}"/>`;
    case "square":
      return `<rect x="${x - 8}" y="${y - 8}" width="16" height="16" fill="${color}"/>`;
    case "dash":
      return `<line x1="${x - 16}" x2="${x + 16}" y1="${y}" y2="${y}" stroke="${color}" stroke-width="3" stroke-dasharray="8,5"/>`;
    case "dots":
      return `<line x1="${x - 16}" x2="${x + 16}" y1="${y}" y2="${y}" stroke="${color}" stroke-width="4" stroke-dasharray="3,6"/>`;
    case "bar":
      return `<rect x="${x - 14}" y="${y - 9}" width="28" height="18" rx="3" fill="${color}"/>`;
  }
}

function legendRow(items: LegendItem[], x0: number, y: number): string {
  let x = x0;
  return items
    .map((it) => {
      const s = symbolSvg(it.symbol, x + 14, y - 8, it.color) + `<text x="${x + 36}" y="${y}" font-size="22" fill="${INK}">${esc(it.label)}</text>`;
      x += 36 + it.label.length * 11.5 + 40;
      return s;
    })
    .join("");
}

export type Figure = { name: string; title: string; svgPath: string; pngPath: string; alt: string; source: string };

/** Frame panels into one figure: title, subtitle, SIMULATION badge, panels, caption and source. */
function compose(f: { title: string; subtitle: string[]; panels: Panel[]; caption: string[]; source: string }): string {
  const parts: string[] = [];
  // Badge: every figure says it is simulation, in words, above its title.
  parts.push(
    `<rect x="${PAD}" y="${PAD}" width="560" height="44" rx="6" fill="none" stroke="${INK}" stroke-width="2.5"/>` +
      `<text x="${PAD + 280}" y="${PAD + 31}" font-size="23" font-weight="700" text-anchor="middle" letter-spacing="2" fill="${INK}">SIMULATION · NOT HARDWARE DATA</text>`,
  );
  let y = PAD + 44 + 50;
  parts.push(`<text x="${PAD}" y="${y}" font-size="35" font-weight="700" fill="${INK}">${esc(f.title)}</text>`);
  y += 12;
  for (const line of f.subtitle) {
    y += 32;
    parts.push(`<text x="${PAD}" y="${y}" font-size="24" fill="${INK2}">${esc(line)}</text>`);
  }
  y += 24;
  for (const p of f.panels) {
    if (p.title) {
      y += 38;
      parts.push(`<text x="${PAD}" y="${y}" font-size="27" font-weight="700" fill="${INK}">${esc(p.title)}</text>`);
    }
    if (p.legend?.length) {
      y += 40;
      parts.push(legendRow(p.legend, PAD, y));
    }
    y += 16;
    parts.push(p.svg.replace(/^<svg /, `<svg x="${PAD}" y="${y}" `));
    y += p.h;
  }
  y += 18;
  parts.push(`<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="2"/>`);
  for (const line of [...f.caption, FOOT]) {
    y += 31;
    parts.push(`<text x="${PAD}" y="${y}" font-size="22" fill="${INK2}">${esc(line)}</text>`);
  }
  y += 34;
  parts.push(`<text x="${PAD}" y="${y}" font-size="20" fill="${INK2}">${esc(f.source)}</text>`);
  y += PAD;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}" font-family="${FONT}">` +
    `<title>${esc(f.title)} (simulation)</title><rect width="${W}" height="${y}" fill="${SURFACE}"/>${parts.join("")}</svg>\n`
  );
}

const FOOT = "SIMULATION ONLY: simulated phantom with estimated parameters (ui/core); not hardware data. Student prototype, not a medical device.";

// ---------------------------------------------------------------------------------------------
function figLumps(A: Analysis): Panel[] {
  const rows = REGION_ORDER.flatMap((g) =>
    A.q1.by_lumps[g].map((d) => ({ region: shortRegion[g], lumps: d.lumps, ...d.ratio })),
  );
  const base = REGION_ORDER.map((g) => ({ region: shortRegion[g], y: A.q1.baseline[g].ratio.median!, label: `planned: ${A.q1.baseline[g].ratio.median!.toFixed(2)}×` }));
  return [
    {
      ...plot({
        // 590 px keeps the whole figure under 1,080 px tall at 1,800 px wide (a 1920 × 1080 projector).
        height: 590,
        marginLeft: 80,
        marginBottom: 70,
        marginTop: 50,
        fx: { domain: REGION_ORDER.map((g) => shortRegion[g]), label: null, padding: 0.12 },
        x: { type: "point", domain: [0, 1, 2, 3, 4, 5], label: "Pockets in the region that are not normal wall (hard, soft or empty)", labelAnchor: "center", labelArrow: "none", labelOffset: 56, padding: 0.4 },
        y: { domain: [1, 6.2], grid: true, label: "Raster ÷ adaptive presses (×)", labelAnchor: "center", labelArrow: "none", tickFormat: (d: number) => `${d}×` },
        marks: [
          Plot.gridY({ stroke: GRID, strokeOpacity: 1 }),
          Plot.ruleY(base, { fx: "region", y: "y", stroke: C2, strokeWidth: 3, strokeDasharray: "10,7" }),
          Plot.text(base, { fx: "region", y: "y", x: 0, text: "label", dy: 22, dx: -10, textAnchor: "start", fill: INK, fontSize: 21, stroke: SURFACE, strokeWidth: 6, paintOrder: "stroke" }),
          Plot.ruleX(rows, { fx: "region", x: "lumps", y1: "min", y2: "max", stroke: INK2, strokeWidth: 2 }),
          Plot.ruleX(rows, { fx: "region", x: "lumps", y1: "p05", y2: "p95", stroke: C1, strokeWidth: 14, strokeLinecap: "round" }),
          Plot.dot(rows, { fx: "region", x: "lumps", y: "median", r: 8, fill: SURFACE, stroke: INK, strokeWidth: 3 }),
          Plot.text(rows, { fx: "region", x: "lumps", y: "max", text: (d: { n: number }) => `n=${d.n}`, dy: -18, fill: INK2, fontSize: 19 }),
        ],
      }),
      legend: [
        { label: "median", color: INK, symbol: "circle" },
        { label: "5th–95th percentile", color: C1, symbol: "bar" },
        { label: "min–max (thin line)", color: INK2, symbol: "square" },
        { label: "planned phantom (HSNHN), 200 walls (median)", color: C2, symbol: "dash" },
      ],
    },
  ];
}

const COARSE_LABEL: Record<string, string> = { default: "default 10 mm × 15°", coarser: "coarser 20 mm × 30°", finer: "finer 5 mm × 10° (F11)" };
const COARSE_ORDER = ["default", "coarser", "finer"];
const COARSE_STYLE = { color: { domain: COARSE_ORDER.map((c) => COARSE_LABEL[c]), range: [C1, C2, C3] }, symbol: { domain: COARSE_ORDER.map((c) => COARSE_LABEL[c]), range: ["circle", "triangle", "square"] } };

function figPlanner(A: Analysis): Panel[] {
  const off: Record<string, number> = { default: -0.1, coarser: 0, finer: 0.1 };
  const rows = REGION_ORDER.flatMap((g) =>
    A.q1.planner[g]
      .filter((d) => d.noise === 1)
      .map((d) => ({
        region: shortRegion[g],
        coarse: COARSE_LABEL[d.coarse],
        xm: d.margin + off[d.coarse],
        ratio: d.ratio.median!,
        ok: d.adaptive_all_correct.rate!,
        lo: d.adaptive_all_correct.lo!,
        hi: d.adaptive_all_correct.hi!,
      })),
  );
  const common = {
    marginLeft: 90,
    marginRight: 30,
    fx: { domain: REGION_ORDER.map((g) => shortRegion[g]), label: null, padding: 0.1 },
    x: { domain: [-0.4, 2.4], ticks: [0, 1, 2], tickFormat: (d: number) => `${d}`, label: "Refine margin (fine cells around each flagged coarse cell)", labelAnchor: "center" as const, labelArrow: "none" as const, labelOffset: 56 },
    ...COARSE_STYLE,
  };
  const legend: LegendItem[] = COARSE_ORDER.map((c, i) => ({ label: `coarse grid ${COARSE_LABEL[c]}`, color: [C1, C2, C3][i], symbol: (["circle", "triangle", "square"] as Sym[])[i] }));
  return [
    {
      title: "A. Adaptive advantage (median over 30 walls)",
      legend,
      ...plot({
        ...common,
        height: 470,
        marginBottom: 70,
        marginTop: 40,
        // Log axis: a ratio is multiplicative, and on a linear 0–12× axis the demo sector's three
        // series (1.3–2.9×) sat within a label's height of each other, so a value label lay on a line.
        y: { type: "log", domain: [1, 13], ticks: [1, 1.5, 2, 3, 4, 6, 8, 12], grid: true, label: "Raster ÷ adaptive presses (×, log scale)", labelAnchor: "center", labelArrow: "none", tickFormat: (d: number) => `${d}×` },
        marks: [
          Plot.gridY({ stroke: GRID, strokeOpacity: 1, ticks: [1, 1.5, 2, 3, 4, 6, 8, 12] }),
          Plot.line(rows, { fx: "region", x: "xm", y: "ratio", z: "coarse", stroke: "coarse", strokeWidth: 2 }),
          Plot.dot(rows, { fx: "region", x: "xm", y: "ratio", fill: "coarse", symbol: "coarse", r: 9, stroke: SURFACE, strokeWidth: 2 }),
          Plot.text(rows.filter((d) => d.coarse === COARSE_LABEL.default), { fx: "region", x: "xm", y: "ratio", text: (d: { ratio: number }) => d.ratio.toFixed(1), dx: -16, dy: -16, textAnchor: "end", fill: INK, fontSize: 20, stroke: SURFACE, strokeWidth: 5, paintOrder: "stroke" }),
          Plot.text(rows.filter((d) => d.coarse === COARSE_LABEL.coarser), { fx: "region", x: "xm", y: "ratio", text: (d: { ratio: number }) => d.ratio.toFixed(1), dx: 16, dy: -16, textAnchor: "start", fill: INK, fontSize: 20, stroke: SURFACE, strokeWidth: 5, paintOrder: "stroke" }),
          // The finer grid is the lowest series in every facet, so its values go below the points.
          Plot.text(rows.filter((d) => d.coarse === COARSE_LABEL.finer), { fx: "region", x: "xm", y: "ratio", text: (d: { ratio: number }) => d.ratio.toFixed(1), dx: 14, dy: 20, textAnchor: "start", fill: INK, fontSize: 20, stroke: SURFACE, strokeWidth: 5, paintOrder: "stroke" }),
        ],
      }),
    },
    {
      title: "B. Adaptive runs with every pocket right and no false alarm (95% Wilson interval)",
      ...plot({
        ...common,
        height: 416,
        marginBottom: 70,
        marginTop: 36,
        y: { domain: [0, 1.05], grid: true, label: "Runs all correct", labelAnchor: "center", labelArrow: "none", tickFormat: (d: number) => pct(d), ticks: [0, 0.25, 0.5, 0.75, 1] },
        marks: [
          Plot.gridY({ stroke: GRID, strokeOpacity: 1 }),
          Plot.ruleX(rows, { fx: "region", x: "xm", y1: "lo", y2: "hi", stroke: "coarse", strokeWidth: 3 }),
          Plot.dot(rows, { fx: "region", x: "xm", y: "ok", fill: "coarse", symbol: "coarse", r: 9, stroke: SURFACE, strokeWidth: 2 }),
        ],
      }),
    },
  ];
}

function figAgreement(A: Analysis): Panel[] {
  const rows = REGION_ORDER.flatMap((g) =>
    A.q1.noise[g]
      .filter((d) => d.drift)
      .map((d) => ({ region: shortRegion[g], spread: `${d.spread}×`, noise: `${d.noise}×`, so: d.same_outcomes.rate!, si: d.same_inclusions.rate! })),
  );
  const heat = (field: "so" | "si", title: string): Panel => ({
    title,
    ...plot({
      height: 400,
      marginLeft: 110,
      marginBottom: 70,
      marginTop: 36,
      padding: 0.04,
      fx: { domain: REGION_ORDER.map((g) => shortRegion[g]), label: null, padding: 0.08 },
      x: { domain: ["0.5×", "1×", "2×", "3×"], label: "Press noise (× documented σ 2 %)", labelAnchor: "center", labelArrow: "none", labelOffset: 56 },
      y: { domain: ["3×", "2×", "1×", "0.5×"], label: "Wall spread (× σ 4 %)", labelAnchor: "center", labelArrow: "none" },
      color: { type: "linear", domain: [0, 1], range: ["#cde2fb", "#0d366b"] },
      marks: [
        Plot.cell(rows, { fx: "region", x: "noise", y: "spread", fill: field, inset: 1.5 }),
        Plot.text(rows, {
          fx: "region",
          x: "noise",
          y: "spread",
          text: (d: Record<string, number>) => pct(d[field]),
          fill: (d: Record<string, number>) => (d[field] >= 0.6 ? "#ffffff" : INK),
          fontSize: 23,
          fontWeight: 700,
        }),
      ],
    }),
  });
  return [
    heat("so", "A. Same outcome at every pocket (hit, miss, false alarm) in both modes"),
    heat("si", "B. Identical finding lists, including false alarms away from pockets"),
  ];
}

function figFalseAlarms(A: Analysis): Panel[] {
  type Row = { mode: string; noise: number; level: string; est: number; lo: number; hi: number };
  const mk = (vary: "softer" | "stiffer"): Row[] =>
    A.q3.thresholds.section
      .filter((d) => (vary === "softer" ? d.stiffer === 1.5 : d.softer === 0.7))
      .flatMap((d) =>
        (["adaptive", "raster"] as const).map((mode) => ({
          mode: mode === "adaptive" ? "Adaptive" : "Raster",
          noise: d.noise,
          level: vary === "softer" ? `softer ≤ ${d.softer}` : `stiffer ≥ ${d.stiffer}`,
          est: d[mode].fa_per_run.est!,
          lo: d[mode].fa_per_run.lo!,
          hi: d[mode].fa_per_run.hi!,
        })),
      );
  const panel = (vary: "softer" | "stiffer", title: string): Panel => {
    const rows = mk(vary);
    const levels = vary === "softer" ? ["softer ≤ 0.6", "softer ≤ 0.7", "softer ≤ 0.8"] : ["stiffer ≥ 1.3", "stiffer ≥ 1.5", "stiffer ≥ 1.8"];
    const offs: Record<string, number> = Object.fromEntries(levels.map((l, i) => [l, (i - 1) * 0.07]));
    const data = rows.map((d) => ({ ...d, xl: Math.log2(d.noise) + offs[d.level] }));
    return {
      title,
      legend: levels.map((l, i) => ({ label: l + (l === "softer ≤ 0.7" || l === "stiffer ≥ 1.5" ? " (default)" : ""), color: [C1, C2, C3][i], symbol: (["circle", "triangle", "square"] as Sym[])[i] })),
      ...plot({
        height: 430,
        marginLeft: 90,
        marginBottom: 70,
        marginTop: 36,
        fx: { domain: ["Adaptive", "Raster"], label: null, padding: 0.08 },
        x: { domain: [-1.4, 1.9], ticks: [-1, 0, 1, Math.log2(3)], tickFormat: (d: number) => `${+(2 ** d).toFixed(1)}×`, label: "Noise: wall spread and press noise, × documented (log scale)", labelAnchor: "center", labelArrow: "none", labelOffset: 56 },
        y: { type: "symlog", domain: [0, 100], ticks: [0, 1, 3, 10, 30, 100], grid: true, label: "False alarms per run (mean)", labelAnchor: "center", labelArrow: "none" },
        color: { domain: levels, range: [C1, C2, C3] },
        symbol: { domain: levels, range: ["circle", "triangle", "square"] },
        marks: [
          Plot.gridY({ stroke: GRID, strokeOpacity: 1, ticks: [0, 1, 3, 10, 30, 100] }),
          Plot.line(data, { fx: "mode", x: "xl", y: "est", z: "level", stroke: "level", strokeWidth: 2 }),
          Plot.ruleX(data, { fx: "mode", x: "xl", y1: "lo", y2: "hi", stroke: "level", strokeWidth: 3 }),
          Plot.dot(data, { fx: "mode", x: "xl", y: "est", fill: "level", symbol: "level", r: 9, stroke: SURFACE, strokeWidth: 2 }),
        ],
      }),
    };
  };
  return [panel("softer", "A. Softer threshold varied (stiffer ≥ 1.5)"), panel("stiffer", "B. Stiffer threshold varied (softer ≤ 0.7)")];
}

function figSubtle(A: Analysis): Panel[] {
  const lab = (kind: string, rel: number, reads: number | null) => `${kind} ${rel.toFixed(1)}×\nreads ${reads?.toFixed(2)}×`;
  const reads = new Map<string, number | null>();
  for (const d of A.q3.subtle.section) if (d.noise === 1 && d.mode === "raster") reads.set(`${d.kind}|${d.target_rel}`, d.centre_rel_median);
  const order: [string, number][] = [
    ["hard", 3],
    ["hard", 2],
    ["hard", 1.5],
    ["soft", 0.5],
    ["soft", 0.7],
  ];
  const domain = order.map(([k, v]) => lab(k, v, reads.get(`${k}|${v}`) ?? null));
  const rows = A.q3.subtle.section.map((d) => ({
    noise: `noise ${d.noise}×`,
    level: lab(d.kind, d.target_rel, reads.get(`${d.kind}|${d.target_rel}`) ?? null),
    mode: d.mode === "adaptive" ? "Adaptive" : "Raster",
    rate: d.hit.rate!,
    lo: d.hit.lo!,
    hi: d.hit.hi!,
    n: d.hit.n,
  }));
  const ad = rows.filter((d) => d.mode === "Adaptive");
  const ra = rows.filter((d) => d.mode === "Raster");
  return [
    {
      legend: [
        { label: "Adaptive", color: C1, symbol: "circle" },
        { label: "Raster", color: C2, symbol: "triangle" },
      ],
      ...plot({
        // 520 px keeps the whole figure under 1,080 px tall at 1,800 px wide.
        height: 520,
        marginLeft: 90,
        marginBottom: 110,
        marginTop: 40,
        fx: { domain: ["noise 1×", "noise 2×"], label: null, padding: 0.14 },
        x: { domain, label: "True contents ratio of the pocket (and what the press at its centre reads, raster, noise 1×)", labelAnchor: "center", labelArrow: "none", labelOffset: 96, tickSize: 0, padding: 0.2 },
        y: { domain: [0.6, 1.02], grid: true, ticks: [0.6, 0.7, 0.8, 0.9, 1], tickFormat: (d: number) => pct(d), label: "Pockets hit (95% Wilson interval; axis from 60%)", labelAnchor: "center", labelArrow: "none" },
        marks: [
          Plot.gridY({ stroke: GRID, strokeOpacity: 1, ticks: [0.6, 0.7, 0.8, 0.9, 1] }),
          Plot.ruleX(ad, { fx: "noise", x: "level", y1: "lo", y2: "hi", stroke: C1, strokeWidth: 3, dx: -16 }),
          Plot.dot(ad, { fx: "noise", x: "level", y: "rate", fill: C1, symbol: "circle", r: 9, dx: -16, stroke: SURFACE, strokeWidth: 2 }),
          Plot.ruleX(ra, { fx: "noise", x: "level", y1: "lo", y2: "hi", stroke: C2, strokeWidth: 3, dx: 16 }),
          Plot.dot(ra, { fx: "noise", x: "level", y: "rate", fill: C2, symbol: "triangle", r: 10, dx: 16, stroke: SURFACE, strokeWidth: 2 }),
        ],
      }),
    },
  ];
}

function figAlignment(A: Analysis): Panel[] {
  const groups = A.q2.alignment.section.filter((d) => d.diameter === 20);
  const label = (c: string) => `coarse grid ${COARSE_LABEL[c]}`;
  const rows = groups.flatMap((gr) =>
    gr.rows
      .filter((r) => r.on_fine_lattice)
      .map((r) => ({ grid: label(gr.coarse), sx: `${r.shift_x_mm > 0 ? "+" : r.shift_x_mm < 0 ? "−" : ""}${Math.abs(r.shift_x_mm)} mm`, sth: `+${r.shift_theta_deg}°`, rate: r.adaptive_all_correct.rate!, text: `${r.adaptive_all_correct.k}/${r.adaptive_all_correct.n}` })),
  );
  return [
    {
      title: "Adaptive runs with every pocket right and no false alarm, of 30 walls per cell (raster: 30/30 in every cell)",
      ...plot({
        height: 430,
        marginLeft: 150,
        marginBottom: 70,
        marginTop: 36,
        padding: 0.04,
        fx: { domain: groups.map((gr) => label(gr.coarse)), label: null, padding: 0.1 },
        x: { domain: [0, 5, 10, 15, 20, 25].map((d) => `+${d}°`), label: "Pockets shifted around the tube (θ)", labelAnchor: "center", labelArrow: "none", labelOffset: 56 },
        y: { domain: ["+10 mm", "+5 mm", "0 mm", "−5 mm"], label: "Shifted along the tube (x)", labelAnchor: "center", labelArrow: "none" },
        color: { type: "linear", domain: [0, 1], range: ["#cde2fb", "#0d366b"] },
        marks: [
          Plot.cell(rows, { fx: "grid", x: "sth", y: "sx", fill: "rate", inset: 1.5 }),
          Plot.text(rows, { fx: "grid", x: "sth", y: "sx", text: "text", fill: (d: { rate: number }) => (d.rate >= 0.6 ? "#ffffff" : INK), fontSize: 23, fontWeight: 700 }),
        ],
      }),
    },
  ];
}

function figDemo(A: Analysis): Panel[] {
  const rows = A.q5.demo.map((d) => {
    const ok = d.adaptive_all_correct.rate === 1;
    return {
      label: `${d.sector} · margin ${d.margin}`,
      presses: d.adaptive_presses.median!,
      ok,
      text: `${d.adaptive_presses.median} presses · ${d.adaptive_minutes.median!.toFixed(2)} min · all correct ${d.adaptive_all_correct.k}/${d.n}${ok ? "" : " (F1: reference flips)"}`,
    };
  });
  const raster = A.q5.demo[0];
  // Raster presses are the same for every option; its minutes differ a little with the contents.
  if (A.q5.demo.some((d) => d.raster_presses !== raster.raster_presses)) throw new Error("fig6: raster presses differ between demo options");
  const rMin = A.q5.demo.map((d) => d.raster_minutes!);
  const rLo = Math.min(...rMin).toFixed(2);
  const rHi = Math.max(...rMin).toFixed(2);
  return [
    {
      legend: [
        { label: "adaptive, all runs correct", color: C1, symbol: "bar" },
        { label: "adaptive, not all runs correct", color: CRIT, symbol: "bar" },
        { label: `raster ${raster.raster_presses} presses, ${rLo === rHi ? rLo : `${rLo}–${rHi}`} min (dashed)`, color: C2, symbol: "dash" },
        { label: "brief: ≈ 90 presses / 3 min (dotted)", color: INK2, symbol: "dots" },
      ],
      ...plot({
        // 620 px keeps the whole figure under 1,080 px tall at 1,800 px wide.
        height: 620,
        marginLeft: 470,
        marginRight: 40,
        marginBottom: 70,
        marginTop: 20,
        x: { domain: [0, 300], grid: true, label: A.q5.demo.every((d) => d.adaptive_presses.min === d.adaptive_presses.max) ? "Presses per adaptive scan (the same on all 30 walls for every option)" : "Presses per adaptive scan (median of 30 walls)", labelAnchor: "center", labelArrow: "none", labelOffset: 56 },
        y: { domain: rows.map((d) => d.label), label: null, padding: 0.25 },
        marks: [
          Plot.gridX({ stroke: GRID, strokeOpacity: 1 }),
          Plot.ruleX([raster.raster_presses], { stroke: C2, strokeWidth: 3, strokeDasharray: "10,7" }),
          Plot.ruleX([90], { stroke: INK2, strokeWidth: 4, strokeDasharray: "3,6" }),
          Plot.barX(rows, { y: "label", x: "presses", fill: (d: { ok: boolean }) => (d.ok ? C1 : CRIT), rx: 4 }),
          Plot.text(rows, { y: "label", x: "presses", text: "text", dx: 12, textAnchor: "start", fill: INK, fontSize: 21, stroke: SURFACE, strokeWidth: 7, paintOrder: "stroke" }),
        ],
      }),
    },
  ];
}

export function renderFigures(A: Analysis, dir: string): Figure[] {
  const n = (k: string) => A.counts.by_experiment[k];
  const defs: { name: string; title: string; subtitle: string[]; panels: Panel[]; caption: string[]; source: string; alt: string }[] = [
    {
      name: "fig1-ratio-by-lumps",
      title: "Fig. 1  The adaptive advantage shrinks as the wall holds more lumps (simulation)",
      subtitle: [
        "All 4⁵ = 1,024 contents of the five pockets (full tube, section: one wall each) and the 64 of the demo sector's three (30 walls each).",
        "Documented noise, thresholds 1.5 / 0.7, refine margin 1, default grids.",
      ],
      panels: figLumps(A),
      caption: [
        `n = runs per point (contents_all: ${n("contents_all")} tasks). Each extra lump costs ${Math.round(A.q1.presses_per_lump.full.min)}–${Math.round(A.q1.presses_per_lump.full.max)} adaptive presses on the full tube (the first lump the most,`,
        `the fifth the least) and ${Math.round(A.q1.presses_per_lump.demo.min)}–${Math.round(A.q1.presses_per_lump.demo.max)} in the demo sector; raster always presses the whole lattice. Demo points pool 30 walls × several contents.`,
      ],
      source: "Source: docs/study/data/analysis/analysis.json, q1.by_lumps, q1.baseline (from runs.csv, pairs.csv).",
      alt: "Ratio of raster to adaptive presses against the number of non-normal pockets, per region.",
    },
    {
      name: "fig2-planner",
      title: "Fig. 2  Planner settings: coarse grid sets the advantage, margin trims it (simulation)",
      subtitle: ["Planned contents (HSNHN), documented noise, thresholds 1.5 / 0.7. 30 walls per point."],
      panels: figPlanner(A),
      caption: (() => {
        const c0 = A.q1.planner.section.find((d) => d.noise === 1 && d.coarse === "coarser" && d.margin === 0)!;
        const al = A.q2.alignment.section.find((d) => d.diameter === 20 && d.coarse === "coarser")!;
        return [
          "The 5 mm × 10° coarse grid fragments every lump into strips of findings (core finding F11), so its accuracy here is an artefact of",
          `clustering, not of the planner. The coarser grid's 100 % holds for the planned pocket positions only: with the pockets shifted against the`,
          `lattice it lost a lump in every run at ${al.offsets_adaptive_none_correct} of ${al.offsets} offsets (Fig. 7). On the section its margin-0 point (${c0.ratio.median!.toFixed(1)}×) is fragile in another way:`,
          `more than 45 % of presses were abnormal in ${c0.share_flag}/${c0.n} runs, the F1 warning level. Noise 2× and every interval: the report's planner table.`,
        ];
      })(),
      source: "Source: docs/study/data/analysis/analysis.json, q1.planner (noise 1×); conditions.csv, experiment = planner.",
      alt: "Ratio and all-correct rate by refine margin and coarse grid, per region.",
    },
    {
      name: "fig3-agreement-noise",
      title: "Fig. 3  Agreement holds at documented noise and frays as wall spread grows (simulation)",
      subtitle: [
        "Planned contents (HSNHN), thresholds 1.5 / 0.7, margin 1. 30 walls per cell; share of the 30 runs.",
        "Drift ON in every cell: −1 % per 100 presses, uncompensated, so the longer raster scan drifts further (see caption).",
      ],
      panels: figAgreement(A),
      caption: (() => {
        const cell = (spread: number, drift: boolean) => A.q1.noise.full.find((d) => d.spread === spread && d.noise === 1 && d.drift === drift)!;
        const kn = (p: { k: number; n: number }) => `${p.k}/${p.n}`;
        return [
          "Most disagreements are extra raster findings away from any pocket. At 2× wall spread that is mostly the assumed drift over raster's longer",
          `scan, not the planner: full tube, press noise 1×, identical findings ${kn(cell(2, true).same_inclusions)} with drift on and ${kn(cell(2, false).same_inclusions)} with drift off (same walls).`,
          `At 3× raster still reports more with drift off (${cell(3, false).raster.fa_per_run.est!.toFixed(1)} against ${cell(3, false).adaptive.fa_per_run.est!.toFixed(1)} false alarms per run). Per-cell 95% Wilson intervals: conditions.csv.`,
        ];
      })(),
      source: "Source: docs/study/data/analysis/analysis.json, q1.noise (panels: drift on; caption: drift on and off); conditions.csv, experiment = noise.",
      alt: "Heat maps of agreement between adaptive and raster across wall spread and press noise.",
    },
    {
      name: "fig4-false-alarms",
      title: "Fig. 4  False alarms per run against noise and thresholds, 100 mm section (simulation)",
      subtitle: [
        "Planned contents (HSNHN); wall spread and press noise scaled together; margin 1. Mean of 30 runs, 95% bootstrap interval.",
        "Both axes are logarithmic: noise on a log scale, false alarms on a log-like (symlog) scale that is linear near 0.",
      ],
      panels: figFalseAlarms(A),
      caption: [
        `Every hard and soft pocket was hit in both modes at ${A.q3.threshold_summary.section.all_hit_both_modes} of ${A.q3.threshold_summary.section.settings} settings, so the thresholds mostly trade false alarms.`,
        "softer ≤ 0.8 sits inside the wall's own spread from 2× noise on. Hit rates and intervals: report thresholds table.",
        "Drift is on (uncompensated): part of raster's higher count is its longer scan drifting further, not only more cells pressed (report Q2).",
      ],
      source: "Source: docs/study/data/analysis/analysis.json, q3.thresholds.section; conditions.csv, experiment = thresholds.",
      alt: "False alarms per run against noise for three softer and three stiffer thresholds, adaptive and raster.",
    },
    {
      name: "fig5-subtle-lumps",
      title: "Fig. 5  How subtle can a lump be? Hits by inclusion strength, 100 mm section (simulation)",
      subtitle: [
        (() => {
          const s = A.q3.subtle.section;
          const h = s.find((d) => d.kind === "hard")!;
          const so = s.find((d) => d.kind === "soft")!;
          return `Thresholds 1.5 / 0.7, margin 1. ${h.walls} walls per point: ${h.hit.n} hard pockets (${h.pockets_per_wall} per wall, soft at ${h.other_kind_level}×), ${so.hit.n} soft pockets (${so.pockets_per_wall} per wall, hard at ${so.other_kind_level}×).`;
        })(),
      ],
      panels: figSubtle(A),
      caption: (() => {
        const r15 = A.q3.subtle.section.find((d) => d.kind === "hard" && d.target_rel === 1.5 && d.noise === 1 && d.mode === "raster")!.centre_rel_median!;
        const d = A.q3.subtle.section.find((x) => x.kind === "hard" && x.target_rel === 1.5 && x.noise === 1 && x.mode === "adaptive")!;
        const o = A.q3.subtle_overall;
        return [
          `A hard 1.5× lump reads about ${r15.toFixed(2)}× at its centre (the press model compresses contrast, core observation O1), at the 1.5 threshold.`,
          `In this simulator adaptive misses such lumps more often than raster: over the strength experiment only adaptive missed ${o.discordant_weakest.adaptive_only_miss} of the weakest`,
          `lumps and only raster ${o.discordant_weakest.raster_only_miss}, the same direction in ${o.cells_adaptive_worse} of ${o.cells_total} region × noise × kind cells; by wall, adaptive was worse on ${o.walls.adaptive_worse} of ${o.walls.walls}`,
          `and raster on ${o.walls.raster_worse} (exact sign test p ${pval(o.walls.sign_p!)}). The size of the gap at one setting is uncertain at 30 walls: this panel's noise 1×`,
          `hard 1.5× point is ${d.paired.adaptive_only_miss} against ${d.paired.raster_only_miss} discordant pockets (p = ${d.paired.mcnemar_exact_p!.toFixed(2)}). Drift was on; raster's own misses all fall on the pocket it presses late (report Q2).`,
        ];
      })(),
      source: "Source: docs/study/data/analysis/analysis.json, q3.subtle.section; pockets.csv, experiment = strength.",
      alt: "Hit rate against true contents ratio for hard and soft lumps, adaptive and raster, at noise 1× and 2×.",
    },
    {
      name: "fig6-demo-options",
      title: "Fig. 6  Demo sector options for open question 1 (simulation)",
      subtitle: ["Sector x 25–85 mm, θ 210–300°: pocket 1 (hard), 2 (soft or as listed), 3 (normal plug). Documented noise, thresholds 1.5 / 0.7. 30 walls each."],
      panels: figDemo(A),
      caption: [
        `Minutes from the simulator's timing model (estimated; about ${A.q1.baseline.demo.adaptive.s_per_press.toFixed(1)} s per adaptive press here, moves included). With two hard pockets and margin 0, more than half the`,
        `presses are abnormal, the median reference flips, and both lumps are lost in all 30 runs (core finding F1).`,
      ],
      source: "Source: docs/study/data/analysis/analysis.json, q5.demo; conditions.csv, experiment = demo.",
      alt: "Adaptive presses and minutes for nine demo sector options.",
    },
  ];
  defs.push(
    (() => {
      const de = A.q2.alignment.section.find((d) => d.diameter === 20 && d.coarse === "default")!;
      const co = A.q2.alignment.section.find((d) => d.diameter === 20 && d.coarse === "coarser")!;
      const d10 = A.q2.alignment.section.find((d) => d.diameter === 10 && d.coarse === "default")!;
      const hd = A.q2.coarse_half_diagonal_mm;
      return {
        name: "fig7-alignment",
        title: "Fig. 7  Where the pockets sit against the scan lattice, 100 mm section (simulation)",
        subtitle: [
          "Planned contents (HSNHN), Ø20 lumps, documented noise, thresholds 1.5 / 0.7, margin 1. All five pocket centres shifted together.",
          "0 mm, +0° is the planned layout that every other figure uses. Cells: the 24 fine-lattice positions inside one 20 mm × 30° cell.",
        ],
        panels: figAlignment(A),
        caption: [
          `Default grid: all correct at ${de.offsets_adaptive_all_correct} of ${de.offsets} offsets (these 24 and 6 half-cell ones); median ratio ${de.ratio_median_min.toFixed(2)}–${de.ratio_median_max.toFixed(2)}× (planned layout ${de.ratio_planned!.toFixed(2)}×). Ø10 lumps: ${d10.offsets_adaptive_all_correct} of ${d10.offsets}.`,
          `Coarser grid: a lump centre can lie up to ${hd.coarser.toFixed(1)} mm from the nearest coarse press (default grid: ${hd.default.toFixed(1)} mm). A lump was hit in every run up to`,
          `${co.hit_in_every_run_up_to_mm!.toFixed(1)} mm and missed from ${co.missed_from_mm!.toFixed(1)} mm, so at ${co.offsets_adaptive_none_correct} of ${co.offsets} offsets no adaptive run was correct. Its 30/30 at the planned layout is luck of position.`,
        ],
        source: "Source: docs/study/data/analysis/analysis.json, q2.alignment.section; conditions.csv, experiment = alignment.",
        alt: "Share of adaptive runs all correct by pocket offset against the scan lattice, default and coarser coarse grid.",
      };
    })(),
  );
  const write = (folder: string, name: string, svg: string) => {
    const svgPath = resolve(folder, `${name}.svg`);
    const pngPath = resolve(folder, `${name}.png`);
    writeFileSync(svgPath, svg);
    const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "Helvetica" }, background: SURFACE }).render().asPng();
    writeFileSync(pngPath, png);
    return { svgPath, pngPath };
  };
  // Slide versions: a two-panel figure is taller than a 1920 × 1080 projector, where it would be
  // scaled to about 0.75 and its 20–22 px text would land near 15–16 px. Each panel is therefore
  // also written on its own (same frame, title, caption and source) to figures/slides/.
  const slideDir = resolve(dir, "slides");
  mkdirSync(slideDir, { recursive: true });
  const out: Figure[] = [];
  for (const d of defs) {
    out.push({ name: d.name, title: d.title, alt: d.alt, source: d.source, ...write(dir, d.name, compose(d)) });
    if (d.panels.length < 2) continue;
    d.panels.forEach((panel, i) => {
      const letter = "abcdef"[i];
      const legend = panel.legend ?? d.panels.find((x) => x.legend?.length)?.legend;
      write(slideDir, d.name.replace(/^(fig\d+)/, `$1${letter}`), compose({ ...d, panels: [{ ...panel, legend }] }));
    });
  }
  return out;
}
