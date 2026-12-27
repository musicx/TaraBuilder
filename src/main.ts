import '@fontsource/fredoka/latin-500.css';
import '@fontsource/zcool-kuaile/index.css';
import './style.css';
import { Quaternion, Vector2, Vector3 } from 'three';
import { COLORS, MATERIALS, type MaterialId } from './materials';
import { SHAPES, type ShapeId } from './shapes';
import { Sound } from './sound';
import type { Language } from './text';
import { UI } from './ui';
import { View } from './view';
import { newBlock, quat, quatArray, World, type Block, type BlockData, type Target } from './world';

const SAVE_KEY = 'tarabuilder.blocks';
const MUTE_KEY = 'tarabuilder.muted';
const LANGUAGE_KEY = 'tarabuilder.language';
const MAX_BLOCKS = 150;
const DRAG_THRESHOLD = 8;

const world = await World.create();
const view = new View(document.querySelector<HTMLCanvasElement>('#stage')!);
const sound = new Sound();
sound.muted = localStorage.getItem(MUTE_KEY) === 'yes';

let selected: Block | null = null;
/** The press being followed: on a block, on a shape button, or (neither) on empty space. */
let press: { pointer: number; start: Vector2; block?: Block; shape?: ShapeId } | null = null;
/** The block in the child's hand, and how far its base is from the pointer on the screen. */
let held: { block: Block; pointer: number; at: Vector2; offset: Vector2 } | null = null;
/** Fingers that are turning or zooming the camera. */
const steering = new Set<number>();

function select(block: Block | null) {
  selected = block;
  ui.show(block?.data ?? null);
}

// ---- Undo and saving ----

const history: string[] = [];
const picture = () => JSON.stringify(world.snapshot());

function remember() {
  history.push(picture());
  if (history.length > 50) history.shift();
}

function undo() {
  const last = history.pop();
  if (!last) return;
  held = null;
  select(null);
  world.restore(JSON.parse(last));
}

function save() {
  localStorage.setItem(SAVE_KEY, picture());
}
setInterval(save, 3000);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---- Building ----

let nextColor = 0;
function create(shape: ShapeId): Block | null {
  if (world.blocks.size >= MAX_BLOCKS) {
    ui.say('full', 3);
    return null;
  }
  remember();
  // Start far below, out of sight and out of the way, until it gets a real place.
  return world.add({ ...newBlock(shape, COLORS[nextColor++ % 9]), position: [0, -5, 0] });
}

/** Drop a block onto a free patch of the board, on the side nearest the camera. */
function dropIn(block: Block) {
  world.hold(block);
  const near = view.camera.position.clone().setY(0).setLength(2);
  world.moveHeld(block, world.freeSpot(block, near));
  world.release(block);
  select(block);
  ui.say(null);
}

function remove(block: Block) {
  if (selected === block) select(null);
  world.remove(block);
}

function act(action: 'turn' | 'flip' | 'copy' | 'remove') {
  if (!selected) return;
  if (action === 'copy') {
    const { data } = selected;
    const block = create(data.shape);
    if (block) { world.update(block, { ...data }); dropIn(block); }
    return;
  }
  remember();
  if (action === 'remove') {
    if (held?.block === selected) held = null;
    remove(selected);
    return;
  }
  let axis = new Vector3(0, 1, 0);
  if (action === 'flip') {
    // Tip over sideways as seen on screen, around whichever board axis points most towards the camera.
    const { x, z } = view.camera.position;
    axis = Math.abs(x) > Math.abs(z) ? new Vector3(Math.sign(x), 0, 0) : new Vector3(0, 0, Math.sign(z));
  }
  const turn = new Quaternion().setFromAxisAngle(axis, action === 'turn' ? Math.PI / 4 : -Math.PI / 2);
  world.update(selected, { pose: quatArray(turn.multiply(quat(selected.data.pose))) });
}

let editing = false;
function edit(change: Partial<BlockData>, done: boolean) {
  if (!selected) return;
  if (!editing) remember();
  editing = !done;
  world.update(selected, change);
}

// ---- Hands ----

function pickUp(block: Block, pointer: number, at: Vector2, offset: Vector2) {
  world.hold(block);
  held = { block, pointer, at, offset };
  select(block);
  ui.shelf.classList.add('open');
}

function target({ block, at, offset }: NonNullable<typeof held>): Target {
  const { origin, direction } = view.ray(at.x + offset.x, at.y + offset.y);
  return world.aim(block, origin, direction);
}

function letGo(at: Vector2) {
  if (!held) return;
  const { block } = held;
  if (ui.shelf.contains(document.elementFromPoint(at.x, at.y))) {
    remove(block);
  } else {
    world.moveHeld(block, target(held));
    world.release(block);
    ui.say(null);
  }
  held = null;
  ui.shelf.classList.remove('open');
}

// Capturing on the window decides who gets the press before the camera controls see it.
addEventListener('pointerdown', (event) => {
  sound.unlock();
  if (event.target !== view.canvas) return;
  if (steering.size) {
    // A second finger makes it a pinch, wherever it lands.
    steering.add(event.pointerId);
    press = null;
    return;
  }
  if (press || held) { view.controls.enabled = false; return; }
  const { origin, direction } = view.ray(event.clientX, event.clientY);
  const block = world.pick(origin, direction) ?? undefined;
  view.controls.enabled = !block;
  if (!block) steering.add(event.pointerId);
  press = { pointer: event.pointerId, start: new Vector2(event.clientX, event.clientY), block };
}, { capture: true });

addEventListener('pointermove', (event) => {
  const at = new Vector2(event.clientX, event.clientY);
  if (held?.pointer === event.pointerId) { held.at = at; return; }
  if (press?.pointer !== event.pointerId || at.distanceTo(press.start) < DRAG_THRESHOLD) return;
  const { start, block, shape } = press;
  press = null;
  if (block && world.blocks.has(block)) {
    remember();
    // Keep the base where it was under the pointer, so the block does not jump when it is picked up.
    const base = new Vector3().copy(block.body.translation());
    base.y += world.extent(block).min.y;
    pickUp(block, event.pointerId, at, view.project(base).sub(start));
  } else if (shape) {
    const fresh = create(shape);
    // Show the new block above a fingertip, where it can be seen.
    if (fresh) {
      pickUp(fresh, event.pointerId, at, new Vector2(0, event.pointerType === 'touch' ? -45 : 0));
      world.moveHeld(fresh, target(held!));
    }
  }
});

addEventListener('pointerup', (event) => {
  steering.delete(event.pointerId);
  if (held?.pointer === event.pointerId) letGo(new Vector2(event.clientX, event.clientY));
  if (press?.pointer !== event.pointerId) return;
  const { block, shape } = press;
  press = null;
  if (shape) {
    const fresh = create(shape);
    if (fresh) dropIn(fresh);
  } else {
    select(block && world.blocks.has(block) ? block : null);
  }
});

addEventListener('pointercancel', (event) => {
  steering.delete(event.pointerId);
  if (held?.pointer === event.pointerId) letGo(held.at);
  if (press?.pointer === event.pointerId) press = null;
});

addEventListener('keydown', (event) => {
  if (event.key === 'Delete' || event.key === 'Backspace') act('remove');
  else if (event.key === 'r') act('turn');
  else if (event.key === 'f') act('flip');
  else if (event.key === 'z' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); undo(); }
});

// ---- Start ----

const ui = new UI(
  {
    grabShape(shape, event) {
      if (!press && !held) press = { pointer: event.pointerId, start: new Vector2(event.clientX, event.clientY), shape };
    },
    edit,
    act,
    undo,
    clear() {
      if (!world.blocks.size) return;
      remember();
      held = null;
      select(null);
      world.restore([]);
    },
    toggleSound() {
      sound.muted = !sound.muted;
      localStorage.setItem(MUTE_KEY, sound.muted ? 'yes' : 'no');
      return sound.muted;
    },
    languageChosen(language) { localStorage.setItem(LANGUAGE_KEY, language); },
  },
  Object.fromEntries((Object.keys(SHAPES) as ShapeId[]).map((id, i) => [id, view.picture(id, 'wood', COLORS[i % 9])])) as Record<ShapeId, string>,
  Object.fromEntries((Object.keys(MATERIALS) as MaterialId[]).map((id) => [id, view.picture('cube', id, MATERIALS[id].natural)])) as Record<MaterialId, string>,
  sound.muted,
  (localStorage.getItem(LANGUAGE_KEY) as Language | null) ?? 'en',
);

world.onImpact = (block, speed) => {
  const [x, y, z] = block.data.size;
  sound.knock(block.data.material, speed, x * y * z);
};

/** A little gate to show what can be built, the first time the game is opened. */
function welcome(): BlockData[] {
  const at = (shape: ShapeId, color: number, x: number, y: number, change: Partial<BlockData> = {}): BlockData =>
    ({ ...newBlock(shape, COLORS[color]), position: [x, y, -1], ...change });
  return [
    at('cube', 5, -2, 0.5), at('cube', 5, 2, 0.5),
    at('cylinder', 2, -2, 1.5), at('cylinder', 2, 2, 1.5),
    at('cone', 0, -2, 2.63), at('cone', 0, 2, 2.63),
    at('arch', 8, 0, 0.75),
    at('heart', 0, 0, 2.13),
  ];
}

const saved = localStorage.getItem(SAVE_KEY);
world.restore(saved ? JSON.parse(saved) : welcome());
if (!saved) ui.say('start');

let before = performance.now();
function frame(now: number) {
  const seconds = Math.min((now - before) / 1000, 0.1);
  before = now;
  if (held) {
    const { block } = held;
    const { position, rotation } = target(held);
    const ease = 1 - Math.exp(-seconds * 25);
    world.moveHeld(block, {
      position: new Vector3().copy(block.body.translation()).lerp(position, ease),
      rotation: new Quaternion().copy(block.body.rotation()).slerp(rotation, ease),
    });
  }
  world.step(seconds);
  if (selected && !world.blocks.has(selected)) select(null);
  view.render(world, selected, !!held, seconds);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
