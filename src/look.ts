import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, MeshPhysicalMaterial, MeshStandardMaterial,
  RepeatWrapping, SRGBColorSpace, type Material, type Texture,
} from 'three';
import type { MaterialId } from './materials';
import type { Size } from './shapes';

/** Near-white patterns that get multiplied by the block's colour. */
function pattern(base: string, draw: (g: CanvasRenderingContext2D, size: number) => void): Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  draw(g, size);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

function dots(g: CanvasRenderingContext2D, size: number, count: number, radius: [number, number], colors: string[]) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[i % colors.length];
    g.beginPath();
    g.ellipse(between(0, size), between(0, size), between(...radius), between(...radius), between(0, 3), 0, 7);
    g.fill();
  }
}

const grain = pattern('#fff', (g, size) => {
  for (let y = 0; y < size; y += between(5, 15)) {
    g.strokeStyle = `rgba(92, 48, 16, ${between(0.08, 0.3)})`;
    g.lineWidth = between(1, 4);
    // Whole waves across the tile, so the grain continues where the texture repeats.
    const [height, phase] = [between(2, 9), between(0, 6)];
    g.beginPath();
    for (let x = 0; x <= size; x += 8) g.lineTo(x, y + Math.sin((x / size) * Math.PI * 2 + phase) * height);
    g.stroke();
  }
});
const speckle = pattern('#dcd9d5', (g, size) => {
  dots(g, size, 90, [20, 70], ['rgba(70,64,60,.07)', 'rgba(255,255,255,.12)']);
  dots(g, size, 2600, [0.5, 3], ['rgba(50,46,44,.35)', 'rgba(255,255,255,.6)', 'rgba(90,84,80,.3)']);
});
const pores = pattern('#fff', (g, size) => {
  dots(g, size, 260, [5, 17], ['rgba(90,50,10,.2)', 'rgba(90,50,10,.3)', 'rgba(90,50,10,.13)']);
});
const brushed = pattern('#f4f4f4', (g, size) => {
  for (let i = 0; i < 900; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.4)';
    g.fillRect(between(-100, size), between(0, size), between(60, 300), 1);
  }
});
const cracks = pattern('#dfe9ef', (g, size) => {
  g.strokeStyle = 'rgba(255,255,255,.9)';
  for (let i = 0; i < 16; i++) {
    let [x, y] = [between(0, size), between(0, size)];
    g.lineWidth = between(1, 3);
    g.beginPath();
    for (let k = 0; k < 5; k++) { g.lineTo(x, y); x += between(-60, 60); y += between(-60, 60); }
    g.stroke();
  }
});

export function makeMaterial(id: MaterialId, color: string): Material {
  switch (id) {
    case 'wood': return new MeshStandardMaterial({ color, map: grain, roughness: 0.62 });
    case 'stone': return new MeshStandardMaterial({
      color: new Color(color).lerp(new Color('#8d8985'), 0.3), map: speckle, bumpMap: speckle, bumpScale: 2, roughness: 0.95,
    });
    case 'metal': return new MeshStandardMaterial({ color, map: brushed, metalness: 0.75, roughness: 0.22 });
    case 'rubber': return new MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.25 });
    case 'ice': return new MeshPhysicalMaterial({
      color: new Color(color).lerp(new Color('#d9f3ff'), 0.2), map: cracks,
      transparent: true, opacity: 0.72, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.05,
    });
    case 'foam': return new MeshStandardMaterial({ color, map: pores, bumpMap: pores, bumpScale: 4, roughness: 1 });
  }
}

/** Project textures from the nearest side at one fixed scale, with wood grain along the longest edge. */
export function applyBoxUV(geometry: BufferGeometry, size: Size) {
  const long = size.indexOf(Math.max(...size));
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 3) {
    const facing = [0, 0, 0];
    for (let k = i; k < i + 3; k++) {
      facing[0] += normal.getX(k); facing[1] += normal.getY(k); facing[2] += normal.getZ(k);
    }
    const strength = facing.map(Math.abs);
    const axis = strength.indexOf(Math.max(...strength));
    const [a, b] = [0, 1, 2].filter((v) => v !== axis);
    const [u, v] = b === long ? [b, a] : [a, b];
    for (let k = i; k < i + 3; k++) {
      uv[k * 2] = position.getComponent(k, u) * 0.5;
      uv[k * 2 + 1] = position.getComponent(k, v) * 0.5;
    }
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
