import type { Point, Surface, Vector } from '../../../shared/document';
import { facade } from '../../facade';
import type { Foreground, Pose } from '../model/types';

export type Projected = { x: number; y: number; depth: number };

export type View = {
  pose: Pose;
  width: number;
  height: number;
  points: (p: Vector) => Point;
  faces: () => { surface: Surface; corners: Point[]; depth: number }[];
  depthAt: (p: Vector) => number;
  /** Exact perspective inverse: pixel -> point on the given surface plane. */
  unproject: (surface: Surface, screen: Point) => { u: number; v: number } | undefined;
};

/** Same pinhole as the main stage camera but pinned to the photo resolution. */
export function makeView(pose: Pose, width: number, height: number): View {
  const yaw = pose.angle * Math.PI / 180;
  const pitch = pose.elevation * Math.PI / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const focal = Math.min(width * 0.93, height * 1.48);
  const rotate = (p: Vector): Projected => {
    const z = p.z * cy - p.x * sy;
    return { x: p.x * cy + p.z * sy, y: p.y * cp + z * sp, depth: z * cp - p.y * sp };
  };
  const points = (p: Vector): Point => {
    const q = rotate(p);
    const s = focal / (17.8 - q.depth);
    return { x: width * 0.5 + q.x * s, y: height * 0.47 + q.y * s };
  };
  const faces = () => facade
    .filter(surface => pose.blocker || !surface.movableBlock)
    .map(surface => {
      const depth = surface.corners.reduce((sum, p) => sum + rotate(p).depth, 0) / 4;
      return { surface, corners: surface.corners.map(points), depth };
    })
    .filter(face => {
      const [a, b, c] = face.corners;
      return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - a.x) > 0;
    })
    .sort((a, b) => a.depth - b.depth);
  const unproject = (surface: Surface, screen: Point): { u: number; v: number } | undefined => {
    const a = (screen.x - width * 0.5) / focal;
    const b = (screen.y - height * 0.47) / focal;
    const originRot = { x: 0, y: 0, z: 17.8 };
    const dirRot = { x: a, y: b, z: -1 };
    const origin = inverseRotate(originRot, cy, sy, cp, sp);
    const dir = inverseRotate(dirRot, cy, sy, cp, sp);
    const [c0, c1] = surface.corners;
    const e1 = { x: c1.x - c0.x, y: c1.y - c0.y, z: c1.z - c0.z };
    const e2 = { x: surface.corners[3].x - c0.x, y: surface.corners[3].y - c0.y, z: surface.corners[3].z - c0.z };
    const normal = cross(e1, e2);
    const denom = dot(normal, dir);
    if (Math.abs(denom) < 1e-9) return undefined;
    const t = dot(normal, { x: c0.x - origin.x, y: c0.y - origin.y, z: c0.z - origin.z }) / denom;
    const hit = { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t };
    const du = dot({ x: hit.x - c0.x, y: hit.y - c0.y, z: hit.z - c0.z }, e1) / dot(e1, e1);
    const dv = dot({ x: hit.x - c0.x, y: hit.y - c0.y, z: hit.z - c0.z }, e2) / dot(e2, e2);
    return { u: du, v: dv };
  };
  return { pose, width, height, points, faces, depthAt: (p) => rotate(p).depth, unproject };
}

function dot(a: Vector, b: Vector) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vector, b: Vector): Vector {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/** Inverse of the orthonormal rotation in makeView: R^T applied to rotated vector. */
function inverseRotate(q: Vector, cy: number, sy: number, cp: number, sp: number): Vector {
  return {
    x: cy * q.x - sp * sy * q.y - cp * sy * q.z,
    y: cp * q.y - sp * q.z,
    z: sy * q.x + sp * cy * q.y + cp * cy * q.z,
  };
}

export function worldPoint(surface: Surface, u: number, v: number): Vector {
  const [a, b, , d] = surface.corners;
  return {
    x: a.x + (b.x - a.x) * u + (d.x - a.x) * v,
    y: a.y + (b.y - a.y) * u + (d.y - a.y) * v,
    z: a.z + (b.z - a.z) * u + (d.z - a.z) * v,
  };
}

export function insidePolygon(points: readonly Point[], point: Point): boolean {
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if ((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) < 0) return false;
  }
  return true;
}

/** Inverse of the affine quad->screen map: recovers the physical wall (u,v). */
export function screenToUV(surface: Surface, view: View, point: Point) {
  return view.unproject(surface, point);
}

export function surfaceSize(surface: Surface) {
  const [a, b, , d] = surface.corners;
  return {
    width: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
    height: Math.hypot(d.x - a.x, d.y - a.y, d.z - a.z),
  };
}

export function foregroundRect(fg: Foreground, width: number, height: number) {
  return { x0: fg.x * width, y0: fg.y * height, x1: (fg.x + fg.width) * width, y1: (fg.y + fg.height) * height };
}

export function inForeground(foreground: Foreground[], width: number, height: number, point: Point): Foreground | undefined {
  return foreground.find(fg => {
    const rect = foregroundRect(fg, width, height);
    return point.x >= rect.x0 && point.x <= rect.x1 && point.y >= rect.y0 && point.y <= rect.y1;
  });
}

/** A nearer facade face that covers the given mark point, if any. */
export function facadeBlocker(view: View, own: Surface, point: Point): Surface | undefined {
  const ownDepth = view.depthAt(worldPoint(own, 0, 0));
  for (const face of view.faces()) {
    if (face.surface.id === own.id) continue;
    if (face.depth <= ownDepth) continue;
    if (insidePolygon(face.corners, point)) return face.surface;
  }
  return undefined;
}
