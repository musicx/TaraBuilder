import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { MATERIALS, type MaterialId } from './materials';
import { shapeOf, type ShapeId, type Size } from './shapes';

type Quat = [x: number, y: number, z: number, w: number];

/** Everything needed to rebuild a block; this is what undo and saving store. */
export interface BlockData {
  shape: ShapeId;
  size: Size;
  color: string;
  material: MaterialId;
  density: number;
  friction: number;
  bounce: number;
  /** The way the child last turned the block. A toppled block returns to it when picked up. */
  pose: Quat;
  position: [number, number, number];
  rotation: Quat;
}

export interface Block {
  data: BlockData;
  body: RAPIER.RigidBody;
  geometry: BufferGeometry;
  /** Set when the visible mesh no longer matches the data. */
  dirty: boolean;
  velocity: Vector3;
}

export interface Target { position: Vector3; rotation: Quaternion }

/** One unit is half a metre, so real gravity (9.81 m/s²) is 19.62 units/s². */
export const GRAVITY = 19.62;
export const BOARD = 18;
export const RIM = 0.4;
const STEP = 1 / 120;
const GRID = 0.25;
/** Clearance left when placing a block, so it never starts out touching. */
const GAP = 0.02;
const CEILING = 12;
/**
 * The engine lets blocks sink into each other when one is over ~1000 times heavier than the other
 * (a huge metal block on a tiny sponge), so masses stay within this range.
 */
const [MIN_MASS, MAX_MASS] = [0.1, 60];
const UP = new Vector3(0, 1, 0);

/** Small sideways moves to try when a block does not quite fit beside its neighbours. */
const NUDGES = [[0, 0], ...[0.02, 0.05, 0.1, 0.15].flatMap((d) => [
  [d, 0], [-d, 0], [0, d], [0, -d], [d, d], [d, -d], [-d, d], [-d, -d],
])];

export const quat = (q: Quat) => new Quaternion(...q);
export const quatArray = (q: { x: number; y: number; z: number; w: number }): Quat => [q.x, q.y, q.z, q.w];

export function newBlock(shape: ShapeId, color: string, material: MaterialId = 'wood'): BlockData {
  const { density, friction, bounce } = MATERIALS[material];
  return {
    shape, color, material, density, friction, bounce,
    size: [...shapeOf(shape).size], pose: [0, 0, 0, 1], position: [0, 0, 0], rotation: [0, 0, 0, 1],
  };
}

/** How far a block is turned away from the nearest 45° heading. */
function headingOffset(rotation: Quaternion): number {
  const x = new Vector3(1, 0, 0).applyQuaternion(rotation);
  const axis = Math.abs(x.y) < 0.5 ? x : new Vector3(0, 0, 1).applyQuaternion(rotation);
  const eighth = Math.PI / 4;
  const angle = Math.atan2(-axis.z, axis.x);
  return angle - Math.round(angle / eighth) * eighth;
}

/** Snap to the grid, with a slightly larger catch zone around the centre. */
const snap = (v: number) => Math.sign(v) * Math.floor(Math.abs(v) / GRID + 0.1) * GRID;

export class World {
  readonly blocks = new Set<Block>();
  /** Called with the closing speed when a block hits something. */
  onImpact: (block: Block, speed: number) => void = () => {};

  private readonly physics = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  private readonly events = new RAPIER.EventQueue(true);
  private readonly byCollider = new Map<number, Block>();
  private pending = 0;

  static async create(): Promise<World> {
    await RAPIER.init();
    return new World();
  }

  private constructor() {
    this.physics.timestep = STEP;
    this.physics.numSolverIterations = 8;
    // Four times the default stiffness, so tall towers and heavy blocks do not visibly squash.
    this.physics.integrationParameters.contact_natural_frequency = 120;
    const half = BOARD / 2;
    const t = RIM / 2;
    const fixed = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
      this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(1).setRestitution(0),
      );
    // Much deeper than it looks: a block squeezed into the floor is pushed out through the nearest side.
    fixed(half, 10, half, 0, -10, 0);
    for (const side of [-1, 1]) {
      fixed(t, t, half, side * (half - t), t, 0);
      fixed(half, t, t, 0, t, side * (half - t));
    }
  }

  add(data: BlockData): Block {
    const body = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(...data.position)
        .setRotation(quat(data.rotation))
        .setAngularDamping(shapeOf(data.shape).rollDamping ?? 0.05)
        .setCcdEnabled(true),
    );
    const block: Block = { data, body, geometry: new BufferGeometry(), dirty: true, velocity: new Vector3() };
    this.blocks.add(block);
    this.rebuild(block);
    return block;
  }

  remove(block: Block) {
    this.byCollider.delete(block.body.collider(0).handle);
    this.physics.removeRigidBody(block.body);
    this.blocks.delete(block);
    this.wakeAll();
  }

  /** Apply edited data. The block's lowest point stays where it is, so it grows upwards. */
  update(block: Block, change: Partial<BlockData>) {
    const bottom = block.body.translation().y + this.extent(block).min.y;
    Object.assign(block.data, change);
    if (change.pose) block.body.setRotation(quat(change.pose), true);
    this.rebuild(block);
    const { x, z } = block.body.translation();
    block.body.setTranslation({ x, y: bottom - this.extent(block).min.y, z }, true);
    this.wakeAll();
  }

  private rebuild(block: Block) {
    const { body, data } = block;
    if (body.numColliders()) {
      this.byCollider.delete(body.collider(0).handle);
      this.physics.removeCollider(body.collider(0), true);
    }
    const def = shapeOf(data.shape);
    const collider = this.physics.createCollider(
      new RAPIER.ColliderDesc(def.collider(data.size))
        // The more slippery surface wins, and so does the bouncier one: ice slides on anything,
        // and a rubber ball bounces off anything.
        .setFriction(data.friction).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(data.bounce).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );
    collider.setMass(Math.min(Math.max(data.density * collider.volume(), MIN_MASS), MAX_MASS));
    this.byCollider.set(collider.handle, block);
    block.geometry.dispose();
    block.geometry = def.geometry(data.size);
    block.dirty = true;
  }

  /** Bounds relative to the block's centre for a given rotation. */
  extent(block: Block, rotation = quat(quatArray(block.body.rotation()))): Box3 {
    const points = block.geometry.getAttribute('position');
    const turn = new Matrix4().makeRotationFromQuaternion(rotation);
    const bounds = new Box3();
    const p = new Vector3();
    for (let i = 0; i < points.count; i++) bounds.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(turn));
    return bounds;
  }

  /** The nearest thing along a ray: a block, or null for the board. Undefined when nothing is hit. */
  pick(origin: Vector3, direction: Vector3): Block | null | undefined {
    const hit = this.physics.castRay(new RAPIER.Ray(origin, direction), 200, true);
    return hit ? this.byCollider.get(hit.collider.handle) ?? null : undefined;
  }

  /** Lift a block out of the simulation while it is in the child's hand. */
  hold(block: Block) {
    block.body.setEnabled(false);
    this.wakeAll();
  }

  moveHeld(block: Block, { position, rotation }: Target) {
    block.body.setTranslation(position, false);
    block.body.setRotation(rotation, false);
  }

  release(block: Block) {
    block.body.setEnabled(true);
    block.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    block.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.wakeAll();
  }

  /**
   * Where a held block goes when the child points along a ray: resting on whatever is under the
   * pointer, or floating in the air when pointing past the board.
   */
  aim(block: Block, origin: Vector3, direction: Vector3): Target {
    const rotation = quat(block.data.pose);
    const hit = this.physics.castRayAndGetNormal(
      new RAPIER.Ray(origin, direction), 200, true, undefined, undefined, undefined, block.body,
    );
    if (!hit) {
      // Slide along the upright plane through the middle of the board that faces the camera.
      const facing = new Vector3(direction.x, 0, direction.z).normalize();
      const point = origin.clone().addScaledVector(direction, -origin.dot(facing) / direction.dot(facing));
      return this.fit(block, point.x, point.z, Math.min(Math.max(point.y, 0), CEILING), rotation);
    }

    const point = origin.clone().addScaledVector(direction, hit.timeOfImpact);
    const support = this.byCollider.get(hit.collider.handle);
    if (!support) {
      const flat = (v: number) => Math.round(v / GRID) * GRID;
      return this.fit(block, flat(point.x), flat(point.z), 0, rotation);
    }

    const normal = new Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    const centre = new Vector3().copy(support.body.translation());
    if (normal.y < 0.6) {
      // Pointing at the side of a block means "on top of it", centred across its depth.
      const side = new Vector3(normal.x, 0, normal.z).normalize();
      point.addScaledVector(side, -point.clone().sub(centre).dot(side));
    }
    // Line up with the block underneath, even if it has drifted or been turned.
    const heading = headingOffset(quat(quatArray(support.body.rotation())));
    const turn = new Quaternion().setFromAxisAngle(UP, heading);
    const local = point.clone().sub(centre).applyQuaternion(turn.clone().invert());
    const { x, z } = new Vector3(snap(local.x), 0, snap(local.z)).applyQuaternion(turn).add(centre);
    return this.fit(block, x, z, normal.y > 0.99 ? point.y : null, turn.multiply(rotation));
  }

  /** A free patch of board near a point, with nothing above it. The block starts in the air over it. */
  freeSpot(block: Block, near: Vector3): Target {
    const rotation = quat(block.data.pose);
    const ground = GAP - this.extent(block, rotation).min.y;
    for (let i = 0; i < 400; i++) {
      const [angle, radius] = [i * 2.4, Math.sqrt(i) * 0.5];
      const [x, z] = this.clamp(block, near.x + Math.cos(angle) * radius, near.z + Math.sin(angle) * radius, rotation);
      const landing = this.dropOnto(block, x, z, rotation);
      if (landing.y < ground + GAP) return { position: landing.setY(ground + 2), rotation };
    }
    return { position: this.dropOnto(block, near.x, near.z, rotation), rotation };
  }

  /** Fit a block at (x, z) with its base at a height, or on top of everything there if it cannot fit. */
  private fit(block: Block, wantX: number, wantZ: number, base: number | null, rotation: Quaternion): Target {
    const [x, z] = this.clamp(block, wantX, wantZ, rotation);
    if (base !== null) {
      const y = base + GAP - this.extent(block, rotation).min.y;
      for (const [dx, dz] of NUDGES) {
        const position = new Vector3(x + dx, y, z + dz);
        const blocker = this.physics.intersectionWithShape(
          position, rotation, block.body.collider(0).shape, undefined, undefined, undefined, block.body,
        );
        if (!blocker) return { position, rotation };
      }
    }
    return { position: this.dropOnto(block, x, z, rotation), rotation };
  }

  private dropOnto(block: Block, x: number, z: number, rotation: Quaternion): Vector3 {
    let top = CEILING;
    for (const other of this.blocks) if (other !== block) top = Math.max(top, other.body.translation().y + 4);
    const start = new Vector3(x, top + 4, z);
    const hit = this.physics.castShape(
      start, rotation, { x: 0, y: -1, z: 0 }, block.body.collider(0).shape,
      0, start.y + 1, true, undefined, undefined, undefined, block.body,
    );
    return start.setY(start.y - (hit ? hit.time_of_impact : start.y) + GAP);
  }

  private clamp(block: Block, x: number, z: number, rotation: Quaternion): [number, number] {
    const { min, max } = this.extent(block, rotation);
    const edge = BOARD / 2 - RIM - GAP;
    return [
      Math.min(Math.max(x, -edge - min.x), edge - max.x),
      Math.min(Math.max(z, -edge - min.z), edge - max.z),
    ];
  }

  step(seconds: number) {
    // After a stall (for example a hidden tab) slow down instead of trying to catch up.
    this.pending = Math.min(this.pending + seconds, STEP * 8);
    for (; this.pending >= STEP; this.pending -= STEP) {
      for (const block of this.blocks) block.velocity.copy(block.body.linvel());
      this.physics.step(this.events);
      this.events.drainCollisionEvents((a, b, started) => {
        if (!started) return;
        const [first, second] = [this.byCollider.get(a), this.byCollider.get(b)];
        const speed = (first?.velocity ?? new Vector3()).distanceTo(second?.velocity ?? new Vector3());
        if (first) this.onImpact(first, speed);
        if (second) this.onImpact(second, speed);
      });
    }
    for (const block of this.blocks) if (block.body.translation().y < -10) this.remove(block);
  }

  /** Height of the tallest block, for framing the camera. */
  height(): number {
    let top = 0;
    for (const { body } of this.blocks) top = Math.max(top, body.translation().y);
    return top;
  }

  snapshot(): BlockData[] {
    return [...this.blocks].map(({ data, body }) => {
      const { x, y, z } = body.translation();
      return { ...data, position: [x, y, z], rotation: quatArray(body.rotation()) };
    });
  }

  restore(blocks: BlockData[]) {
    for (const block of this.blocks) this.remove(block);
    for (const data of blocks) this.add(data);
  }

  private wakeAll() {
    for (const { body } of this.blocks) body.wakeUp();
  }
}
