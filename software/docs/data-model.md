# Data model, simulator and draft protocol

Values marked (est.) are estimates for the simulator, not measurements. Replace them with real data once the hardware runs.

## Coordinates
- **x**: axial position along the pipe, mm. x = 0 at the first press position (home), positive deeper into the pipe. Travel 0–150 mm.
- **θ**: angle around the wall, degrees 0–360, measured from straight up (+Y) toward the operator's right (+Z). Rotation unwinds rather than wrapping past 360°.
- Wall (liner bore) radius **r = 38.45 mm** (bore Ø76.9). Phantom pipe: 4 in Sch40, 114.3 OD × 102.3 ID × 300 long, liner 280 long.
- Unrolled map: horizontal = x (mm), vertical = θ (°) or arc length r·θ (mm). 3D: point = (x, r·cos θ, r·sin θ) on the cylinder.

## Grid
| Pass | Δθ | Δx | Cells over 0–150 mm × 360° |
|---|---|---|---|
| Coarse | 15° | 10 mm | 16 × 24 = 384 |
| Fine | 5° | 5 mm | 31 × 72 = 2,232 |
Raster = fine grid everywhere. Adaptive = coarse everywhere, then fine cells around any coarse cell whose relative stiffness is outside the normal band, plus a one-cell margin.

Reference numbers from the planning stage (est.): 100 mm section with 2 lumps: adaptive ≈ 348 presses / 12 min, raster ≈ 1,440 presses / 49 min (≈ 4×). 200 mm with 3 lumps: 642 / 22 min vs 2,880 / 98 min. About 2 s per press including moves.

## One press
1. Move to (x, θ), always approaching from the same direction (backlash).
2. Tare the load cell.
3. Advance the tip until contact (force above a small threshold), then press until **depth 4 mm past contact or force 4 N**, whichever comes first.
4. Retract.
Samples at 80 Hz (HX711 rate): `{ t_ms, depth_mm, force_N }`.

Derived per press:
- `contactDepth_mm`, `peakForce_N`, `maxDepth_mm`, `hitLimit: "depth" | "force"`.
- **stiffness_Npmm**: slope of force vs depth from 1 to 3 mm past contact (least squares).
- **relStiffness**: stiffness ÷ median stiffness of cells classed normal in this run (1.0 = normal).
- Class: `stiffer` if relStiffness ≥ 1.5, `softer` if ≤ 0.7, else `normal` (thresholds editable).

## Simulated phantom
- Normal wall: stiffness ≈ 0.6 N/mm (est.), cell-to-cell spread ±8%, per-press noise ±4%, optional slow drift (foam creep) of −1% per 100 presses.
- Force–depth curve: mildly non-linear (F = k·d·(1 + 0.15·d)), with sensor noise ≈ 0.01 N.
- Pockets: Ø20 mm inclusions under the cover layer, centred at:

| Pocket | x (mm) | θ (°) | Default contents | Relative stiffness at centre (est.) |
|---|---|---|---|---|
| 1 | 40 | 290 | hard (PLA) | 3.0 |
| 2 | 60 | 215 | soft (cotton) | 0.5 |
| 3 | 80 | 255 | normal (foam plug) | 1.0 ± 5% |
| 4 | 100 | 300 | hard (PLA) | 3.0 |
| 5 | 110 | 190 | normal (foam plug) | 1.0 ± 5% |

- The effect falls off smoothly from the pocket edge over about the tip radius (5 mm): the 10 mm dome still feels a hard puck at 7 mm off-centre (≥ 1.5×).
- Contents per pocket are configurable (hard / soft / normal / empty), so any validation trial can be simulated. Seeded RNG for repeatable runs.
- Step loss: after each scan, report a rehoming error (est. 0–0.05 mm advance, 0–0.2° rotation).

## Records
```ts
type Press = {
  id: number; t0: number;            // ms since run start
  x: number; theta: number;          // mm, deg
  pass: "coarse" | "fine" | "raster" | "calib";
  samples: { t: number; d: number; f: number }[];
  contactDepth: number; maxDepth: number; peakForce: number;
  hitLimit: "depth" | "force";
  stiffness: number; relStiffness?: number;
  cls?: "stiffer" | "normal" | "softer";
};
type Finding = {
  cls: "stiffer" | "softer";
  x: number; theta: number;          // centre
  extentX: number; extentTheta: number;
  meanRel: number; cells: number;
  nearestPocket?: number; locErr_mm?: number;
};
type Run = {
  id: string; name: string; startedAt: string;
  mode: "raster" | "adaptive" | "calib";
  region: { x0: number; x1: number; th0: number; th1: number };
  grid: { coarse: { dx: number; dth: number }; fine: { dx: number; dth: number } };
  limits: { maxDepth: number; maxForce: number };
  presses: Press[]; findings: Finding[]; duration_s: number;
  groundTruth?: Record<1|2|3|4|5, "hard" | "soft" | "normal" | "empty">;
  stepLoss?: { adv_mm: number; rot_deg: number };
  source: "simulator" | "device"; seed?: number;
};
```

## DataSource interface (the UI's only door to hardware)
```ts
interface DataSource {
  kind: "simulator" | "device";
  connect(): Promise<void>; disconnect(): Promise<void>;
  status(): Observable<DeviceStatus>;      // link, homed per axis, x, theta, depth, force, state, error
  home(axes?: ("adv" | "rot" | "press")[]): Promise<void>;
  jog(axis: "adv" | "rot" | "press", delta: number): Promise<void>;
  moveTo(x: number, theta: number): Promise<void>;
  tare(): Promise<void>;
  press(limits: { maxDepth: number; maxForce: number }): Promise<PressRaw>; // streams samples while running
  samples(): Observable<{ t: number; d: number; f: number }>;
  stop(): Promise<void>;                   // immediate; also disables the drivers
}
```
Implement `SimulatorSource` fully (real-time and fast playback) and a `WebSerialSource` that can open a port and speaks the draft protocol below. Screens never import either directly.

## Draft serial protocol (DRAFT: firmware will finalise it)
Newline-delimited JSON at 115200 baud.
- Host → device: `{"cmd":"hello"}`, `{"cmd":"home","axes":["adv","rot"]}`, `{"cmd":"jog","axis":"adv","d":1.0}`, `{"cmd":"move","x":40,"th":290}`, `{"cmd":"tare"}`, `{"cmd":"press","maxDepth":4,"maxForce":4}`, `{"cmd":"stop"}`.
- Device → host: `{"ev":"hello","fw":"0.1.0"}`, `{"ev":"status","x":..,"th":..,"d":..,"f":..,"homed":{"adv":true,"rot":true},"state":"idle|moving|pressing|homing|error"}`, `{"ev":"s","t":..,"d":..,"f":..}` (press samples), `{"ev":"press_done","contact":..,"maxD":..,"peakF":..,"limit":"depth|force"}`, `{"ev":"error","code":"..","msg":".."}`.
