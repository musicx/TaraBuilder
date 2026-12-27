import RAPIER from '@dimforge/rapier3d-compat';
import {
  BufferGeometry, ConeGeometry, ExtrudeGeometry, LatheGeometry, Shape as Outline, SphereGeometry, Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export type Size = [x: number, y: number, z: number];
type Point = [x: number, y: number];

export type SizeLabel = 'length' | 'height' | 'depth' | 'width' | 'base' | 'size';

/** One size slider. Shapes that must stay round link several axes to the same slider. */
interface SizeControl { label: SizeLabel; axes: number[] }

interface ShapeDef {
  size: Size;
  controls: SizeControl[];
  geometry(size: Size): BufferGeometry;
  collider(size: Size): RAPIER.Shape;
  /** Slows spinning. Stands in for rolling resistance, which the engine does not model. */
  rollDamping?: number;
}

const BOX_CONTROLS: SizeControl[] = [
  { label: 'length', axes: [0] }, { label: 'height', axes: [1] }, { label: 'depth', axes: [2] },
];
const ROUND_CONTROLS: SizeControl[] = [{ label: 'width', axes: [0, 2] }, { label: 'height', axes: [1] }];
const FLAT_CONTROLS: SizeControl[] = [{ label: 'size', axes: [0, 1] }, { label: 'depth', axes: [2] }];

const bevelOf = (size: Size) => Math.min(0.06, Math.min(...size) * 0.2);

function hull(points: number[][]): RAPIER.Shape {
  return new RAPIER.ConvexPolyhedron(new Float32Array(points.flat()));
}

function compound(parts: RAPIER.Shape[]): RAPIER.Shape {
  if (parts.length === 1) return parts[0];
  return new RAPIER.Compound(
    parts,
    parts.map(() => ({ x: 0, y: 0, z: 0 })),
    parts.map(() => ({ x: 0, y: 0, z: 0, w: 1 })),
  );
}

/** A flat outline pushed out along z. Points span -0.5..0.5; physics needs it cut into convex parts. */
function prism(outline: Point[], parts: Point[][] = [outline]) {
  return {
    geometry(size: Size) {
      const b = bevelOf(size);
      const shape = new Outline(outline.map(([x, y]) => new Vector2(x * size[0], y * size[1])));
      const geometry = new ExtrudeGeometry(shape, {
        depth: size[2] - 2 * b, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3,
      });
      geometry.translate(0, 0, b - size[2] / 2);
      return toCreasedNormals(geometry, 0.6);
    },
    collider(size: Size) {
      return compound(parts.map((part) => hull(
        part.flatMap(([x, y]) => [-0.5, 0.5].map((z) => [x * size[0], y * size[1], z * size[2]])),
      )));
    },
  };
}

function lathe(profile: Point[]) {
  return toCreasedNormals(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 48), 0.6);
}

function range(count: number, at: (t: number) => Point): Point[] {
  return Array.from({ length: count + 1 }, (_, i) => at(i / count));
}

/** Stretch an outline to fill exactly -0.5..0.5 on both axes. */
function fit(points: Point[]): (p: Point) => Point {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return ([x, y]) => [(x - x0) / (x1 - x0) - 0.5, (y - y0) / (y1 - y0) - 0.5];
}

function arch() {
  // The opening is 2/3 of the width and height. At 45° the ray through it meets the outer corner,
  // so 12 steps give convex pieces that follow the outline exactly.
  const inner = range(12, (t) => [Math.cos(t * Math.PI) / 3, -0.5 + (Math.sin(t * Math.PI) * 2) / 3]);
  const outer = inner.map(([x, y]): Point => {
    const k = Math.min(0.5 / Math.max(Math.abs(x), 1e-9), 1 / Math.max(y + 0.5, 1e-9));
    return [x * k, -0.5 + (y + 0.5) * k];
  });
  const parts = inner.slice(1).map((p, i) => [inner[i], outer[i], outer[i + 1], p]);
  const opening = range(32, (t) => [Math.cos(t * Math.PI) / 3, -0.5 + (Math.sin(t * Math.PI) * 2) / 3]);
  return prism([...opening, [-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0.5, -0.5]], parts);
}

function star() {
  const raw = Array.from({ length: 10 }, (_, i): Point => {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.52 : 1;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const norm = fit(raw);
  const points = raw.map(norm);
  const centre = norm([0, 0]);
  const parts = [0, 2, 4, 6, 8].map((i) => [centre, points[(i + 9) % 10], points[i], points[i + 1]]);
  return prism(points, parts);
}

function heart() {
  const curve = (t: number): Point => {
    const a = t * Math.PI;
    return [16 * Math.sin(a) ** 3, 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)];
  };
  // Blunt the tip, like a real toy block, so the heart can stand up.
  const right = range(40, curve).filter(([, y]) => y > -12.5);
  right.push([2.7, -12.5]);
  const mirror = ([x, y]: Point): Point => [-x, y];
  const norm = fit([...right, ...right.map(mirror)]);
  const half = [...right, [0, -12.5] as Point];
  return prism(
    [...right, ...right.slice(1).reverse().map(mirror)].map(norm),
    [half.map(norm), half.map(mirror).map(norm)],
  );
}

const box = {
  controls: BOX_CONTROLS,
  geometry: (s: Size) => new RoundedBoxGeometry(...s, 3, bevelOf(s)),
  collider: (s: Size) => new RAPIER.Cuboid(s[0] / 2, s[1] / 2, s[2] / 2),
};

export const SHAPES = {
  cube: { size: [1, 1, 1], ...box },
  plank: { size: [3, 0.25, 1], ...box },
  cylinder: {
    size: [1, 1, 1], controls: ROUND_CONTROLS, rollDamping: 0.8,
    geometry(s) {
      const [r, h, b] = [s[0] / 2, s[1] / 2, bevelOf(s)];
      const corner = (cy: number, from: number) => range(4, (t) => {
        const a = from + (t * Math.PI) / 2;
        return [r - b + Math.cos(a) * b, cy + Math.sin(a) * b];
      });
      return lathe([[0, -h], ...corner(-h + b, -Math.PI / 2), ...corner(h - b, 0), [0, h]]);
    },
    collider: (s) => new RAPIER.Cylinder(s[1] / 2, s[0] / 2),
  },
  ball: {
    size: [1, 1, 1], controls: [{ label: 'size', axes: [0, 1, 2] }], rollDamping: 0.8,
    geometry: (s) => new SphereGeometry(s[0] / 2, 40, 28).toNonIndexed(),
    collider: (s) => new RAPIER.Ball(s[0] / 2),
  },
  cone: {
    size: [1, 1.25, 1], controls: ROUND_CONTROLS, rollDamping: 0.8,
    geometry(s) {
      const [r, h] = [s[0] / 2, s[1] / 2];
      return lathe([[0, -h], [r - 0.02, -h], [r, -h + 0.02], [0.03, h - 0.03], [0, h]]);
    },
    collider: (s) => new RAPIER.Cone(s[1] / 2, s[0] / 2),
  },
  pyramid: {
    size: [1.5, 1, 1.5], controls: [{ label: 'base', axes: [0, 2] }, { label: 'height', axes: [1] }],
    geometry(s) {
      const geometry = new ConeGeometry(s[0] * Math.SQRT1_2, s[1], 4).rotateY(Math.PI / 4);
      return toCreasedNormals(geometry, 0.1);
    },
    collider: (s) => hull([
      [0, s[1] / 2, 0],
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => [(x * s[0]) / 2, -s[1] / 2, (z * s[2]) / 2]),
    ]),
  },
  roof: {
    size: [1.5, 0.75, 1], controls: BOX_CONTROLS,
    ...prism([[-0.5, -0.5], [0.5, -0.5], [0, 0.5]]),
  },
  ramp: {
    size: [2, 1, 1], controls: BOX_CONTROLS,
    ...prism([[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5]]),
  },
  arch: { size: [3, 1.5, 1], controls: BOX_CONTROLS, ...arch() },
  half: {
    size: [2, 1, 1], controls: BOX_CONTROLS,
    ...prism(range(28, (t) => [Math.cos(t * Math.PI) / 2, -0.5 + Math.sin(t * Math.PI)])),
  },
  star: { size: [1.25, 1.25, 0.5], controls: FLAT_CONTROLS, ...star() },
  heart: { size: [1.25, 1.25, 0.5], controls: FLAT_CONTROLS, ...heart() },
} satisfies Record<string, ShapeDef>;

export type ShapeId = keyof typeof SHAPES;

export const shapeOf = (id: ShapeId): ShapeDef => SHAPES[id];

export const MIN_SIZE = 0.25;
export const MAX_SIZE = 4;
export const SIZE_STEP = 0.25;

/** The whole block bigger or smaller, or null when that would make it too big or too small. */
export function scaled(size: Size, factor: number): Size | null {
  const next = size.map((v) => v * factor) as Size;
  return Math.min(...next) >= 0.1 && Math.max(...next) >= 0.4 && Math.max(...next) <= MAX_SIZE ? next : null;
}

/** Set one slider's linked axes to a new length. */
export function resized(size: Size, axes: number[], value: number): Size {
  return size.map((v, i) => (axes.includes(i) ? value : v)) as Size;
}
