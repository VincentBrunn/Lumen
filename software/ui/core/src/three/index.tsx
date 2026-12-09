// 3D building blocks (react-three-fiber). Units: mm. Tube axis = world +X, x from 0 to 150.
// theta: 0° = +Y, increasing toward +Z. Concepts supply the Canvas, camera, lights and styling.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { Html } from "@react-three/drei";
import { cylinderPoint, deg2rad, TRAVEL_MM, WALL_RADIUS_MM } from "../geometry";
import { drawTubeTexture, type MapCell, type MapStyle } from "../map";
import { POCKETS } from "../phantom";
import type { Finding } from "../types";

/** Cylinder geometry whose UVs match drawTubeTexture: u = theta/360, v = x/150. */
export function useTubeGeometry(radius = WALL_RADIUS_MM, length = TRAVEL_MM, radial = 144, axial = 30) {
  return useMemo(() => {
    const g = new THREE.CylinderGeometry(radius, radius, length, radial, axial, true);
    // Local y (axis) → world X; local z (u = 0) → world +Y; local x (u = 0.25) → world +Z.
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
    g.applyMatrix4(m);
    g.translate(length / 2, 0, 0);
    return g;
  }, [radius, length, radial, axial]);
}

/** A CanvasTexture of the unrolled map, redrawn when cells change. */
export function useTubeTexture(cells: MapCell[], style: Partial<MapStyle> = {}, findings?: Finding[], width = 2048, height = 1024) {
  const canvas = useMemo(() => document.createElement("canvas"), []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);
  const styleKey = JSON.stringify(style);
  useEffect(() => {
    drawTubeTexture(canvas, cells, style, findings, width, height);
    texture.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, findings, styleKey, width, height, canvas, texture]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

export type TubeMeshProps = {
  cells: MapCell[];
  style?: Partial<MapStyle>;
  findings?: Finding[];
  /** Material tweaks. */
  roughness?: number;
  metalness?: number;
  opacity?: number;
  side?: THREE.Side;
  emissiveIntensity?: number;
  onPick?: (x: number, theta: number) => void;
};

/** The wall with the stiffness map wrapped onto it. */
export function TubeMesh({ cells, style, findings, roughness = 0.7, metalness = 0, opacity = 1, side = THREE.DoubleSide, emissiveIntensity = 0, onPick }: TubeMeshProps) {
  const geom = useTubeGeometry();
  const tex = useTubeTexture(cells, style, findings);
  return (
    <mesh
      geometry={geom}
      onClick={
        onPick
          ? (e) => {
              e.stopPropagation();
              const p = e.point;
              onPick(p.x, ((Math.atan2(p.z, p.y) * 180) / Math.PI + 360) % 360);
            }
          : undefined
      }
    >
      <meshStandardMaterial
        map={tex}
        roughness={roughness}
        metalness={metalness}
        transparent={opacity < 1}
        opacity={opacity}
        side={side}
        emissive={emissiveIntensity ? new THREE.Color("#ffffff") : undefined}
        emissiveMap={emissiveIntensity ? tex : undefined}
        emissiveIntensity={emissiveIntensity}
      />
    </mesh>
  );
}

export type ProbeProps = { x: number; theta: number; depth?: number; color?: string; tipColor?: string; shaftBack?: number };

/** Probe: shaft on the tube axis from outside the pipe to x, head with a tip pointing at theta. */
export function ProbeMarker({ x, theta, depth = 0, color = "#9aa4b2", tipColor = "#ffffff", shaftBack = 60 }: ProbeProps) {
  const len = x + shaftBack;
  const tipReach = WALL_RADIUS_MM - 6 + Math.min(4, depth);
  const t = deg2rad(theta);
  const dir = new THREE.Vector3(0, Math.cos(t), Math.sin(t));
  const tipPos = dir.clone().multiplyScalar(tipReach);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return (
    <group>
      <mesh position={[x - len / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[6, 6, len, 24]} />
        <meshStandardMaterial color={color} roughness={0.4} metalness={0.6} />
      </mesh>
      <group position={[x, 0, 0]}>
        <mesh quaternion={q} position={dir.clone().multiplyScalar(tipReach / 2).toArray()}>
          <cylinderGeometry args={[3, 3, tipReach, 16]} />
          <meshStandardMaterial color={color} roughness={0.4} metalness={0.6} />
        </mesh>
        <mesh position={tipPos.toArray()}>
          <sphereGeometry args={[5, 24, 16]} />
          <meshStandardMaterial color={tipColor} roughness={0.3} emissive={tipColor} emissiveIntensity={0.4} />
        </mesh>
      </group>
    </group>
  );
}

/** Pocket number labels on the wall (optional overlay). */
export function PocketLabels({ className, offset = 6 }: { className?: string; offset?: number }) {
  return (
    <group>
      {POCKETS.map((p) => (
        <Html key={p.id} position={cylinderPoint(p.x, p.theta, WALL_RADIUS_MM + offset)} center className={className}>
          {p.id}
        </Html>
      ))}
    </group>
  );
}

export const TUBE = { radius: WALL_RADIUS_MM, length: TRAVEL_MM, center: [TRAVEL_MM / 2, 0, 0] as [number, number, number] };
