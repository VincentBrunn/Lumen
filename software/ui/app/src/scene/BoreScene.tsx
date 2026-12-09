// The hero: a full-bleed bore with the map painted on its wall, the probe, and three camera moments.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { CameraControls, Html, Line, PerformanceMonitor } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { POCKETS, WALL_RADIUS_MM, cellAt, circularMean, cylinderPoint, deg2rad, unrollCells, type Finding, type MapCell, type MapStyle, type Region } from "@pm/core";
import { useApp, useLiveCells, useResultRun } from "@pm/core/react";
import { ProbeMarker, TubeMesh, TUBE } from "@pm/core/three";
import type { ScreenId } from "@pm/core";
import { usePalette, useMode, type Palette } from "../theme";
import { useColormap, usePrefs } from "../prefs";

const R = TUBE.radius;
const L = TUBE.length;
const dir = (th: number) => new THREE.Vector3(0, Math.cos(deg2rad(th)), Math.sin(deg2rad(th)));

type Shot = { key: string; kind: "establish" | "follow" | "reveal" | "static"; pos: THREE.Vector3; target: THREE.Vector3 };

const regionCentre = (r: Region) => ({ x: (r.x0 + r.x1) / 2, th: (r.th0 + r.th1) / 2 });

/** Camera outside the pipe, on the far side from the wall at `th`, looking across the cutaway bore at it. */
function cutaway(x: number, th: number, dist: number, xBack: number, lift = 0.25): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const v = dir(th).multiplyScalar(-1);
  // Keep the camera off the poles so the tube stays horizontal on screen.
  v.y = Math.min(0.72, Math.max(-0.55, v.y + lift));
  const zs = Math.abs(v.z) < 0.2 ? 1 : Math.sign(v.z);
  v.z = zs * Math.sqrt(Math.max(0.05, 1 - v.y * v.y));
  v.normalize();
  const target = new THREE.Vector3(x, 0, 0).add(dir(th).multiplyScalar(R * 0.25));
  const pos = target.clone().add(v.multiplyScalar(dist)).add(new THREE.Vector3(-xBack, 0, 0));
  return { pos, target };
}

function establish(r: Region): Shot {
  const c = regionCentre(r);
  const { target } = cutaway(c.x, c.th, 0, 0);
  // From beyond the open end (x < 0), off-axis, looking down the bore at the sector.
  const pos = cutaway(0, c.th, 150, 0, 0.35).pos.setX(-190);
  return { key: `est:${c.x}:${c.th}`, kind: "establish", pos, target };
}

function follow(x: number, th: number): Shot {
  const d = dir(th);
  const p = dir(th + 90);
  // Ahead of the head (no shaft there), across the bore, looking back at the pressed wall and the probe.
  const pos = new THREE.Vector3(x + 60, 0, 0).add(d.clone().multiplyScalar(-29)).add(p.clone().multiplyScalar(12));
  const target = new THREE.Vector3(x - 8, 0, 0).add(d.clone().multiplyScalar(R - 8));
  return { key: `fol:${x.toFixed(1)}:${th.toFixed(1)}`, kind: "follow", pos, target };
}

function reveal(r: Region, th?: number, far = 1): Shot {
  const c = regionCentre(r);
  const span = Math.max(r.x1 - r.x0, ((r.th1 - r.th0) / 360) * 2 * Math.PI * R);
  const dist = Math.min(420, 170 + span * 1.1) * far;
  const { pos, target } = cutaway(c.x, th ?? c.th, dist, 40);
  return { key: `rev:${c.x}:${th ?? c.th}:${far}`, kind: "reveal", pos, target };
}

function staticShot(key: string, s: { pos: THREE.Vector3; target: THREE.Vector3 }): Shot {
  return { key, kind: "static", ...s };
}

/** Shift the rendered view so the scene's focus lands where the HUD leaves room (fractions of the viewport). */
function ViewOffset({ fx, fy }: { fx: number; fy: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    camera.setViewOffset(size.width, size.height, fx * size.width, fy * size.height, size.width, size.height);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, fx, fy, invalidate]);
  return null;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Drives CameraControls between shots: dolly (linear path), orbit (spherical about target), or cut. */
function Director({ shot, instant }: { shot: Shot; instant: boolean }) {
  const ref = useRef<CameraControls>(null);
  const invalidate = useThree((s) => s.invalidate);
  const prev = useRef<Shot | null>(null);
  const tween = useRef<null | { from: { p: THREE.Vector3; t: THREE.Vector3 }; to: Shot; t0: number; dur: number; orbit: boolean }>(null);

  useEffect(() => {
    const cc = ref.current;
    if (!cc) return;
    const last = prev.current;
    prev.current = shot;
    if (!last || instant) {
      tween.current = null;
      void cc.setLookAt(shot.pos.x, shot.pos.y, shot.pos.z, shot.target.x, shot.target.y, shot.target.z, false);
      invalidate();
      return;
    }
    // Moment 1: establishing → follow is the 2.5 s dolly into the bore. Moment 3: reveal is a 1.5 s orbit.
    const dur = last.kind === "establish" && shot.kind === "follow" ? 2.5 : shot.kind === "follow" ? 0.7 : shot.kind === "reveal" ? 1.5 : 1.1;
    const orbit = shot.kind === "reveal" && last.kind === "follow";
    tween.current = {
      from: { p: cc.getPosition(new THREE.Vector3()), t: cc.getTarget(new THREE.Vector3()) },
      to: shot,
      t0: performance.now(),
      dur: dur * 1000,
      orbit,
    };
    invalidate();
  }, [shot, instant, invalidate]);

  const tmpP = useMemo(() => new THREE.Vector3(), []);
  const tmpT = useMemo(() => new THREE.Vector3(), []);
  const o1 = useMemo(() => new THREE.Vector3(), []);
  const o2 = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const tw = tween.current;
    const cc = ref.current;
    if (!tw || !cc) return;
    const k = Math.min(1, (performance.now() - tw.t0) / tw.dur);
    const e = ease(k);
    tmpT.lerpVectors(tw.from.t, tw.to.target, e);
    if (tw.orbit) {
      o1.subVectors(tw.from.p, tw.from.t);
      o2.subVectors(tw.to.pos, tw.to.target);
      const r = THREE.MathUtils.lerp(o1.length(), o2.length(), e);
      const q = new THREE.Quaternion().setFromUnitVectors(o1.clone().normalize(), o2.clone().normalize());
      const qe = new THREE.Quaternion().slerp(q, e);
      tmpP.copy(o1).normalize().applyQuaternion(qe).multiplyScalar(r).add(tmpT);
    } else {
      tmpP.lerpVectors(tw.from.p, tw.to.pos, e);
    }
    void cc.setLookAt(tmpP.x, tmpP.y, tmpP.z, tmpT.x, tmpT.y, tmpT.z, false);
    if (k >= 1) tween.current = null;
    state.invalidate();
  });

  return <CameraControls ref={ref} makeDefault minDistance={4} maxDistance={900} dollySpeed={0.5} />;
}

function RegionOutline({ region, color }: { region: Region; color: string }) {
  const pts = useMemo(() => {
    const r = R + 0.9;
    const out: [number, number, number][] = [];
    const n = Math.max(8, Math.round((region.th1 - region.th0) / 3));
    for (let i = 0; i <= n; i++) out.push(cylinderPoint(region.x0, region.th0 + ((region.th1 - region.th0) * i) / n, r));
    for (let i = 0; i <= n; i++) out.push(cylinderPoint(region.x1, region.th1 - ((region.th1 - region.th0) * i) / n, r));
    out.push(out[0]);
    return out;
  }, [region]);
  const pts2 = useMemo(() => pts.map(([x, y, z]) => [x, y * ((R - 0.9) / (R + 0.9)), z * ((R - 0.9) / (R + 0.9))] as [number, number, number]), [pts]);
  return (
    <group>
      <Line points={pts} color={color} lineWidth={3} />
      <Line points={pts2} color={color} lineWidth={3} />
    </group>
  );
}

function ProbeRig({ x, theta, depth, pressing, P, glow }: { x: number; theta: number; depth: number; pressing: boolean; P: Palette; glow: boolean }) {
  const d = dir(theta);
  const tipReach = R - 6 + Math.min(4, depth);
  const tip = d.clone().multiplyScalar(tipReach).setX(x);
  const ringPos = d.clone().multiplyScalar(R - 0.4).setX(x);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
  const ringR = 4 + Math.min(4, depth) * 1.1;
  return (
    <group>
      <ProbeMarker x={x} theta={theta} depth={depth} color={P.shaft} tipColor={P.tip} shaftBack={70} />
      {glow && <mesh position={tip}>
        <sphereGeometry args={[5.4, 24, 16]} />
        <meshBasicMaterial color={new THREE.Color(P.tip).multiplyScalar(pressing ? 1.8 : 1.3)} transparent opacity={0.3} toneMapped={false} depthWrite={false} />
      </mesh>}
      <mesh position={ringPos} quaternion={q}>
        <torusGeometry args={[ringR, 0.5, 8, 48]} />
        <meshBasicMaterial color={P.tip} toneMapped={false} />
      </mesh>
      {glow && <pointLight position={d.clone().multiplyScalar(R - 14).setX(x)} color={P.tip} intensity={pressing ? 120 : 70} distance={90} decay={2} />}
    </group>
  );
}

/** Subscribes to live device status on its own so per-sample updates only re-render the probe. */
function ProbeLive() {
  const x = useApp((s) => s.status.x);
  const theta = useApp((s) => s.status.theta);
  const depth = useApp((s) => Math.max(0, s.status.depth - 1.2));
  const pressing = useApp((s) => s.status.state === "pressing");
  const P = usePalette();
  const mode = useMode();
  return <ProbeRig x={x} theta={theta} depth={depth} pressing={pressing} P={P} glow={mode === "dark"} />;
}

function Rings({ color }: { color: string }) {
  return (
    <group>
      {[0, L].map((x) => (
        <mesh key={x} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[R + 0.6, 1.1, 10, 128]} />
          <meshBasicMaterial color={color} />
        </mesh>
      ))}
      {/* Faint outer shell so the culled near half still reads as a pipe. */}
      <mesh position={[L / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[R + 0.5, R + 0.5, L, 96, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.07} side={THREE.FrontSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

export type SceneProps = { screen: ScreenId };

export const BoreScene = memo(function BoreScene({ screen }: SceneProps) {
  const colormap = useColormap();
  const P = usePalette();
  const mode = useMode();
  const presenter = usePrefs((p) => p.presenter);
  const followPick = usePrefs((p) => p.follow);
  const followPref = presenter ? "outside" : followPick;
  const showPockets = useApp((s) => s.settings.showPockets);
  const reduceMotion = useApp((s) => s.settings.reduceMotion);
  // Coarse position only: the scene re-renders per 5 mm / 5°, not per force sample (ProbeLive handles those).
  const qx = useApp((s) => Math.round(s.status.x / 5) * 5);
  const qth = useApp((s) => Math.round(s.status.theta / 5) * 5);
  const phase = useApp((s) => s.scan.phase);
  const resumePhase = useApp((s) => s.scan.resumePhase);
  const current = useApp((s) => s.scan.current);
  const scanFindings = useApp((s) => s.scan.findings);
  const scanRegion = useApp((s) => s.scan.config?.region);
  const replayOf = useApp((s) => s.scan.replayOf);
  const speed = useApp((s) => s.settings.playbackSpeed);
  const setupRegion = useApp((s) => s.setup.region);
  const selectedId = useApp((s) => s.selectedPressId);
  const liveCells = useLiveCells();
  const run = useResultRun();
  const runCells = useMemo(() => (run ? unrollCells(run) : []), [run]);
  const [dpr, setDpr] = useState<number | [number, number]>([1, 2]);

  const onResults = screen === "results" || screen === "trials" || screen === "settings";
  const cells: MapCell[] = onResults ? runCells : screen === "setup" ? [] : liveCells;
  const findings: Finding[] | undefined = onResults ? run?.findings : screen === "setup" ? undefined : scanFindings;

  const style = useMemo<Partial<MapStyle>>(
    () => ({ colormap, background: P.unscanned, gridColor: P.grid, cellBorder: P.cellBorder, glyphs: true, findingStroke: P.ink, pockets: false, probeColor: null }),
    [colormap, P],
  );

  const instant = reduceMotion || (typeof navigator !== "undefined" && navigator.webdriver);

  // ---- choose the shot ----
  const liveRegion = scanRegion ?? setupRegion;
  const effPhase = phase === "paused" ? (resumePhase ?? "coarse") : phase;
  const fast = !!replayOf && speed >= 10;
  let shot: Shot;
  if (screen === "live") {
    if ((effPhase === "coarse" || effPhase === "raster") && current && !fast && followPref === "follow") shot = follow(current.x, current.theta);
    else if (effPhase === "refining" || effPhase === "coarse" || effPhase === "raster") shot = reveal(liveRegion, undefined, 0.95);
    else if (effPhase === "complete" || effPhase === "stopped") shot = reveal(liveRegion, undefined, 1.1);
    else if (effPhase === "error") shot = current && followPref === "follow" ? follow(current.x, current.theta) : reveal(liveRegion);
    else shot = establish(liveRegion);
  } else if (screen === "setup") {
    shot = { ...reveal(setupRegion, undefined, 1.1), kind: "static" };
  } else if (screen === "results") {
    const r = run?.region ?? setupRegion;
    const fs = run?.findings ?? [];
    const th = fs.length ? circularMean(fs.map((f) => f.theta)) : undefined;
    const x = fs.length ? fs.reduce((a, f) => a + f.x, 0) / fs.length : undefined;
    const rr = x !== undefined && r.th1 - r.th0 >= 359 ? { ...r, x0: Math.max(0, x - 50), x1: Math.min(L, x + 50) } : r;
    shot = { ...reveal(rr, th, rr.th1 - rr.th0 >= 359 ? 0.9 : 1.2), kind: "static" };
  } else if (screen === "connect" || screen === "demo") {
    shot = staticShot(`con:${qx}:${qth}`, cutaway(Math.max(20, qx), qth, 210, 60));
  } else {
    shot = staticShot("wide", { pos: new THREE.Vector3(-120, 150, 260), target: new THREE.Vector3(80, 0, 0) });
  }
  // Memo on the key so a new object each render doesn't restart the tween.
  const stableShot = useMemo(() => shot, [shot.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPick =
    screen === "results"
      ? (x: number, th: number) => {
          const c = cellAt(runCells, x, th);
          if (c) useApp.getState().selectPress(c.id);
        }
      : undefined;

  return (
    <Canvas
      flat
      frameloop="demand"
      dpr={dpr}
      camera={{ fov: 50, near: 1, far: 4000, position: [-190, 120, 220] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      aria-hidden
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={[P.canvas]} />
      <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr([1, 2])} flipflops={3} onFallback={() => setDpr(1)} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[-200, 300, 200]} intensity={0.5} color={mode === "dark" ? "#C9D0FF" : "#FFFFFF"} />
      <TubeMesh cells={cells} style={style} findings={findings} side={THREE.BackSide} emissiveIntensity={0.85} roughness={0.85} onPick={onPick} />
      {onResults && selectedId != null && <SelectedMarker cells={runCells} id={selectedId} />}
      <Rings color={P.edge} />
      {screen === "setup" && <RegionOutline region={setupRegion} color={P.ink} />}
      {showPockets && <WallLabels />}
      {screen !== "trials" && screen !== "settings" && <ProbeLive />}
      <Director shot={stableShot} instant={!!instant} />
      <ViewOffset fx={screen === "live" && !presenter ? -0.07 : screen === "results" && selectedId != null ? -0.16 : screen === "demo" ? 0.04 : 0} fy={screen === "live" && !presenter ? -0.03 : 0} />
      {mode === "dark" && (
        <EffectComposer multisampling={4}>
          <Bloom luminanceThreshold={1} luminanceSmoothing={0.1} intensity={0.55} mipmapBlur />
          <Vignette offset={0.32} darkness={0.55} />
        </EffectComposer>
      )}
    </Canvas>
  );
});

function SelectedMarker({ cells, id }: { cells: MapCell[]; id: number }) {
  const c = cells.find((k) => k.id === id);
  if (!c) return null;
  const pts: [number, number, number][] = [];
  const r = R - 0.8;
  const n = 12;
  for (let i = 0; i <= n; i++) pts.push(cylinderPoint(c.x0, c.th0 + ((c.th1 - c.th0) * i) / n, r));
  for (let i = 0; i <= n; i++) pts.push(cylinderPoint(c.x1, c.th1 - ((c.th1 - c.th0) * i) / n, r));
  pts.push(pts[0]);
  return <Line points={pts} color={usePalette().accent} lineWidth={4} />;
}

/**
 * Pocket number labels that hide when their spot on the wall faces away from the camera
 * (the near half of the tube is culled, so a label there would float over the far wall).
 */
function WallLabels() {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const pts = useMemo(() => POCKETS.map((p) => new THREE.Vector3(...cylinderPoint(p.x, p.theta, WALL_RADIUS_MM - 7))), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    pts.forEach((pt, i) => {
      const el = refs.current[i];
      if (!el) return;
      // Inward wall normal at the label; the camera must be on the inner side of the wall to see it.
      tmp.set(0, -pt.y, -pt.z).normalize();
      const seen = tmp.dot(camera.position.clone().sub(pt)) > 0;
      el.style.opacity = seen ? "1" : "0";
    });
  });
  return (
    <group>
      {POCKETS.map((p, i) => (
        <Html key={p.id} position={pts[i]} center zIndexRange={[1, 0]}>
          <div className="pocket-label" ref={(el) => { refs.current[i] = el; }}>
            {p.id}
          </div>
        </Html>
      ))}
    </group>
  );
}
