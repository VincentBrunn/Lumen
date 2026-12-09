// Shared data shapes. Mirrors docs/data-model.md; keep the two in step.

export type Axis = "adv" | "rot" | "press";
export type PassKind = "coarse" | "fine" | "raster" | "calib";
export type StiffClass = "stiffer" | "normal" | "softer";
export type ScanMode = "raster" | "adaptive" | "calib";
export type PocketId = 1 | 2 | 3 | 4 | 5;
export type PocketContents = "hard" | "soft" | "normal" | "empty";
export type GroundTruth = Record<PocketId, PocketContents>;

export type Sample = { t: number; d: number; f: number }; // ms since press start, mm, N

export type Region = { x0: number; x1: number; th0: number; th1: number };
export type GridStep = { dx: number; dth: number };
export type Grid = { coarse: GridStep; fine: GridStep };
export type Limits = { maxDepth: number; maxForce: number };
export type Thresholds = { stiffer: number; softer: number };

/** Raw result of one press as the device (or simulator) reports it. */
export type PressRaw = {
  samples: Sample[];
  contactDepth: number;
  maxDepth: number; // depth past contact at the end of the press, mm
  peakForce: number;
  hitLimit: "depth" | "force";
};

export type Press = {
  id: number;
  t0: number; // ms since run start
  x: number;
  theta: number;
  pass: PassKind;
  samples: Sample[];
  contactDepth: number;
  maxDepth: number;
  peakForce: number;
  hitLimit: "depth" | "force";
  stiffness: number; // N/mm (nominal)
  relStiffness?: number;
  cls?: StiffClass;
};

export type Finding = {
  cls: "stiffer" | "softer";
  x: number;
  theta: number;
  extentX: number;
  extentTheta: number;
  meanRel: number;
  cells: number;
  nearestPocket?: PocketId;
  locErr_mm?: number;
};

export type Run = {
  id: string;
  name: string;
  startedAt: string;
  mode: ScanMode;
  region: Region;
  grid: Grid;
  limits: Limits;
  presses: Press[];
  findings: Finding[];
  duration_s: number;
  groundTruth?: GroundTruth;
  stepLoss?: { adv_mm: number; rot_deg: number };
  source: "simulator" | "device";
  seed?: number;
  /** How the run ended. Not in the original data model; added for the UI. */
  outcome?: "complete" | "stopped" | "error";
  /** Planned press count at the time the run ended. */
  planned?: number;
  /** Phantom used by the simulator, kept so replays stay honest. */
  phantom?: PhantomConfig;
};

export type LinkState = "disconnected" | "connecting" | "connected" | "error";
export type MachineState = "idle" | "moving" | "pressing" | "homing" | "error";

export type DeviceStatus = {
  link: LinkState;
  state: MachineState;
  homed: Record<Axis, boolean>;
  x: number;
  theta: number;
  depth: number;
  force: number;
  port?: string;
  firmware?: string;
  error?: { code: string; msg: string };
};

export type PocketDef = { id: PocketId; x: number; theta: number; diameter: number };

export type PhantomConfig = {
  seed: number;
  contents: GroundTruth;
  /** Normal wall stiffness, N/mm (est.). */
  kNormal: number;
  /** Cell-to-cell spread (1 sigma, fraction). */
  spread: number;
  /** Per-press noise (1 sigma, fraction). */
  noise: number;
  /** Force sensor noise, N (1 sigma). */
  forceNoise: number;
  /** Drift per 100 presses, fraction (negative = softening). */
  driftPer100: number;
};

export type ScanConfig = {
  mode: Exclude<ScanMode, "calib">;
  region: Region;
  grid: Grid;
  limits: Limits;
  thresholds: Thresholds;
  name?: string;
  groundTruth?: GroundTruth;
};

export type ScanPhase =
  | "idle"
  | "coarse"
  | "refining"
  | "raster"
  | "paused"
  | "complete"
  | "stopped"
  | "error";
