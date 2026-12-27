import { Vector3 } from 'three';
import { beforeEach, describe, expect, test } from 'vitest';
import { MATERIALS, type MaterialId } from '../src/materials';
import { SHAPES, type ShapeId } from '../src/shapes';
import { GRAVITY, newBlock, quat, quatArray, World, type Block, type BlockData } from '../src/world';

let world: World;
beforeEach(async () => { world = await World.create(); });

type At = [x: number, y: number, z: number];
const shapeIds = Object.keys(SHAPES) as ShapeId[];

function add(shape: ShapeId, position: At, change: Partial<BlockData> = {}): Block {
  return world.add({ ...newBlock(shape, '#fff'), ...change, position });
}
function made(material: MaterialId): Partial<BlockData> {
  const { density, friction, bounce } = MATERIALS[material];
  return { material, density, friction, bounce };
}
function run(seconds: number) {
  for (let i = 0; i < seconds * 60; i++) world.step(1 / 60);
}
const pos = (b: Block) => new Vector3().copy(b.body.translation());
/** 1 when the block is upright, 0 when it lies on its side. */
const upright = (b: Block) => new Vector3(0, 1, 0).applyQuaternion(quat(quatArray(b.body.rotation()))).y;
/** Put a block where a ray straight down at (x, z) points, and let go. */
function place(shape: ShapeId, x: number, z: number, change: Partial<BlockData> = {}): Block {
  const block = add(shape, [0, 30, 0], change);
  world.hold(block);
  world.step(1 / 60);
  world.moveHeld(block, world.aim(block, new Vector3(x, 25, z), new Vector3(0, -1, 0)));
  world.release(block);
  return block;
}

describe('laws of physics', () => {
  test('light and heavy blocks fall together, at h = ½gt²', () => {
    const light = add('cube', [-3, 10, 0], made('foam'));
    const heavy = add('cube', [3, 10, 0], made('metal'));
    run(0.5);
    const fallen = 0.5 * GRAVITY * 0.5 ** 2;
    expect(10 - pos(light).y).toBeCloseTo(fallen, 1);
    expect(pos(light).y).toBeCloseTo(pos(heavy).y, 3);
  });

  test('mass is density times volume, and follows size', () => {
    const cube = add('cube', [0, 3, 0], made('stone'));
    world.step(1 / 60);
    expect(cube.body.mass()).toBeCloseTo(2.5, 3);
    world.update(cube, { size: [2, 2, 2] });
    world.step(1 / 60);
    expect(cube.body.mass()).toBeCloseTo(20, 2);
    const arch = add('arch', [5, 3, 0], made('stone'));
    world.step(1 / 60);
    // 3 × 1.5 block minus a half-circle opening of radius 1.
    expect(arch.body.mass() / 2.5).toBeCloseTo(4.5 - Math.PI / 2, 1);
  });

  test('a bouncy ball rises to about e² of its drop height, a stone one stays down', () => {
    const peakAfterBounce = (material: MaterialId, x: number) => {
      const ball = add('ball', [x, 4.5, 0], made(material));
      run(0.75); // the 4-unit fall takes 0.64 s
      let peak = 0;
      for (let i = 0; i < 60; i++) { run(1 / 60); peak = Math.max(peak, pos(ball).y - 0.5); }
      return peak;
    };
    expect(peakAfterBounce('rubber', -3)).toBeGreaterThan(4 * 0.8 ** 2 * 0.85);
    expect(peakAfterBounce('stone', 3)).toBeLessThan(0.1);
  });

  test('a block slides down a slope exactly when friction is below the slope (1 over 2)', () => {
    const moved = (friction: number, z: number) => {
      const slope = { friction: 1, bounce: 0, density: 5 };
      const ramp = add('ramp', [0, 0.5, z], slope);
      // Rest it on the slope: half its height away, along the slope's normal.
      const [nx, ny] = [Math.sin(Math.atan(0.5)), Math.cos(Math.atan(0.5))];
      const angle = -Math.atan(0.5) / 2;
      const block = add('cube', [-0.3 + nx * 0.255, 0.65 + ny * 0.255, z], {
        friction, size: [0.5, 0.5, 0.5], rotation: [0, 0, Math.sin(angle), Math.cos(angle)],
      });
      const start = pos(block);
      run(2);
      expect(pos(ramp).x).toBeCloseTo(0, 1);
      return pos(block).distanceTo(start);
    };
    expect(moved(MATERIALS.ice.friction, -6)).toBeGreaterThan(1);
    expect(moved(0.45, -3)).toBeGreaterThan(0.5);
    expect(moved(0.55, 0)).toBeLessThan(0.02);
    expect(moved(MATERIALS.wood.friction, 3)).toBeLessThan(0.02);
  });

  test('a block tips off an edge only when its centre of mass is past the edge', () => {
    add('cube', [-4, 0.5, 0], made('stone'));
    add('cube', [4, 0.5, 0], made('stone'));
    const safe = add('plank', [-4 + 0.4, 1.13, 0]);
    const over = add('plank', [4 + 0.6, 1.13, 0]);
    run(3);
    expect(upright(safe)).toBeCloseTo(1, 2);
    expect(upright(over)).toBeLessThan(0.98);
  });
});

describe('building', () => {
  test('a tower of 12 cubes stands still', () => {
    const tower = Array.from({ length: 12 }, () => place('cube', 0, 0));
    run(10);
    tower.forEach((block, i) => {
      expect(pos(block).distanceTo(new Vector3(0, i + 0.5, 0))).toBeLessThan(0.1);
    });
  });

  test.each([
    ['metal cube on foam', [1, 1, 1], [1, 1, 1]],
    ['huge metal on foam', [1, 1, 1], [4, 4, 4]],
    ['huge metal on a crumb of foam', [0.5, 0.5, 0.5], [4, 4, 4]],
  ] as const)('%s does not sink in by more than 0.1', (_, small, big) => {
    const foam = place('cube', 0, 0, { ...made('foam'), size: [...small] });
    const metal = place('cube', 0, 0, { ...made('metal'), size: [...big] });
    run(1.5);
    expect(pos(foam).y).toBeGreaterThan(small[1] / 2 - 0.1);
    expect(pos(metal).y).toBeGreaterThan(big[1] / 2);
  });

  test.each(shapeIds.filter((id) => id !== 'ball'))('%s stands upright where it is put', (shape) => {
    const block = place(shape, 2, 2);
    const start = pos(block);
    run(4);
    expect(upright(block)).toBeCloseTo(1, 2);
    expect(pos(block).distanceTo(start)).toBeLessThan(0.05);
  });

  test.each(shapeIds)('%s has matching looks and physics', (shape) => {
    const block = add(shape, [0, 3, 0]);
    const { min, max } = world.extent(block);
    const size = SHAPES[shape].size;
    max.sub(min).toArray().forEach((v, i) => expect(v).toBeCloseTo(size[i], 1));
    world.step(1 / 60);
    // Dropping it puts the physical shape's lowest point where the visible one is.
    run(1.5);
    if (shape !== 'ball') expect(pos(block).y).toBeCloseTo(size[1] / 2, 1);
  });

  test('blocks fit under an arch and on top of it', () => {
    place('arch', 0, 0, made('stone'));
    const low = add('ball', [0, 30, 0], { size: [0.5, 0.5, 0.5] });
    world.hold(low);
    world.step(1 / 60);
    // Look in under the arch from the front.
    const eye = new Vector3(0, 2, 6);
    const under = world.aim(low, eye, new Vector3(0, 0, 0).sub(eye).normalize());
    expect(under.position.y).toBeCloseTo(0.27, 1);
    expect(Math.abs(under.position.z)).toBeLessThan(0.3);
    expect(world.aim(low, new Vector3(0, 9, 0), new Vector3(0, -1, 0)).position.y).toBeCloseTo(1.77, 1);
  });

  test('a new block lines up with a turned block below it', () => {
    const turned = place('cube', 3, 3);
    const a = 0.2;
    turned.body.setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }, true);
    const top = place('cube', 3.1, 3.05);
    run(1);
    expect(pos(top).x).toBeCloseTo(pos(turned).x, 1);
    expect(top.body.rotation().y).toBeCloseTo(Math.sin(a / 2), 2);
  });

  test('taking away a support makes the block above fall', () => {
    const bottom = place('cube', 0, 0);
    const top = place('cube', 0, 0);
    run(3);
    world.hold(bottom);
    run(1);
    expect(pos(top).y).toBeCloseTo(0.5, 1);
  });

  test('growing a block at the bottom lifts the tower instead of blowing it up', () => {
    const [low, mid, high] = [0, 0, 0].map(() => place('cube', 0, 0));
    run(1);
    for (const height of [1.25, 1.5, 1.75, 2]) { world.update(low, { size: [1, height, 1] }); run(0.2); }
    run(3);
    expect(pos(low).y).toBeCloseTo(1, 1);
    expect(pos(mid).y).toBeCloseTo(2.5, 1);
    expect(pos(high).y).toBeCloseTo(3.5, 1);
  });

  test('free spots are clear of existing blocks', () => {
    for (let i = 0; i < 30; i++) {
      const block = add('plank', [0, 30, 0]);
      world.hold(block);
      world.step(1 / 60);
      world.moveHeld(block, world.freeSpot(block, new Vector3(0, 0, 4)));
      world.release(block);
      run(1);
      expect(pos(block).y).toBeCloseTo(0.125, 1);
    }
  });

  test('a saved build comes back the same after a round trip', () => {
    place('arch', 0, 0);
    place('heart', 0, 0);
    run(2);
    const saved = JSON.stringify(world.snapshot());
    place('ball', 4, 4);
    world.restore(JSON.parse(saved));
    expect(world.blocks.size).toBe(2);
    expect(JSON.parse(JSON.stringify(world.snapshot()))[1].position[1])
      .toBeCloseTo(JSON.parse(saved)[1].position[1], 4);
  });
});
