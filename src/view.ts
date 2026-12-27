import {
  BackSide, CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type BufferGeometry, type Material,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyBoxUV, makeMaterial } from './look';
import type { MaterialId } from './materials';
import { shapeOf, type ShapeId, type Size } from './shapes';
import { BOARD, RIM, type Block, type World } from './world';

const OUTLINE = 0.13;
const outlineMaterial = new MeshBasicMaterial({ color: '#4b2e63', side: BackSide, transparent: true });

type BlockMesh = Mesh<BufferGeometry, Material>;

export class View {
  readonly camera = new PerspectiveCamera(36, 1, 0.1, 200);
  readonly controls: OrbitControls;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly meshes = new Map<Block, BlockMesh>();
  private readonly outline = new Mesh<BufferGeometry, Material>(undefined, outlineMaterial);

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    this.scene.environment = new PMREMGenerator(this.renderer).fromScene(new RoomEnvironment()).texture;
    this.scene.environmentIntensity = 0.4;
    this.scene.add(new HemisphereLight('#ffffff', '#ffe3c2', 0.55));
    const sun = new DirectionalLight('#fff2dc', 2.7);
    sun.position.set(-7, 18, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 16, bottom: -14, far: 50 });
    this.scene.add(sun);

    this.addBoard();
    this.outline.renderOrder = 1;

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true, enablePan: false, minDistance: 6, minPolarAngle: 0.15, maxPolarAngle: 1.52,
    });
    this.resize();
    const direction = new Vector3(0.28, 0.5, 1).normalize();
    this.controls.target.set(0, 1.2, 0);
    // Narrow screens step back until most of the board's width is visible.
    const distance = Math.max(22, 17 / this.camera.aspect);
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    this.controls.maxDistance = distance * 1.8;
    addEventListener('resize', () => this.resize());
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    // On tall screens the controls cover the lower half, so show the board higher up.
    const shift = innerHeight > innerWidth ? innerHeight * 0.2 : 0;
    this.camera.setViewOffset(innerWidth, innerHeight, 0, shift, innerWidth, innerHeight);
  }

  private addBoard() {
    const wood = new MeshStandardMaterial({ color: '#e0a968', roughness: 0.7 });
    const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(0.15, h / 2.5)), wood);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    add(BOARD, 1, BOARD, 0, -0.52, 0);
    const edge = BOARD / 2 - RIM / 2;
    for (const side of [-1, 1]) {
      add(RIM, RIM + 0.3, BOARD, side * edge, RIM / 2 - 0.15, 0);
      add(BOARD, RIM + 0.3, RIM, 0, RIM / 2 - 0.15, side * edge);
    }

    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#8fd0b2';
    g.fillRect(0, 0, size, size);
    const inner = BOARD - 2 * RIM;
    for (let i = -8; i <= 8; i++) {
      const p = (0.5 + i / inner) * size;
      g.fillStyle = i % 4 ? 'rgba(255,255,255,.38)' : 'rgba(255,255,255,.8)';
      const w = i % 4 ? 4 : 7;
      g.fillRect(p - w / 2, 0, w, size);
      g.fillRect(0, p - w / 2, size, w);
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const mat = new Mesh(new PlaneGeometry(inner, inner), new MeshStandardMaterial({ map, roughness: 0.95 }));
    mat.rotation.x = -Math.PI / 2;
    mat.receiveShadow = true;
    this.scene.add(mat);
  }

  /** Make the visible meshes match the blocks in the world. */
  private sync(world: World) {
    for (const [block, mesh] of this.meshes) {
      if (world.blocks.has(block)) continue;
      mesh.removeFromParent();
      mesh.material.dispose();
      this.meshes.delete(block);
      block.geometry.dispose();
    }
    for (const block of world.blocks) {
      let mesh = this.meshes.get(block);
      if (!mesh) {
        mesh = new Mesh<BufferGeometry, Material>();
        mesh.castShadow = mesh.receiveShadow = true;
        this.meshes.set(block, mesh);
        this.scene.add(mesh);
      }
      if (block.dirty) {
        applyBoxUV(block.geometry, block.data.size);
        mesh.geometry = block.geometry;
        mesh.material.dispose();
        mesh.material = makeMaterial(block.data.material, block.data.color);
        if (this.outline.parent === mesh) this.outlineAround(block);
        block.dirty = false;
      }
      mesh.position.copy(block.body.translation());
      mesh.quaternion.copy(block.body.rotation());
    }
  }

  private outlineAround(block: Block) {
    this.outline.geometry.dispose();
    this.outline.geometry = shapeOf(block.data.shape).geometry(block.data.size.map((v) => v + OUTLINE) as Size);
  }

  render(world: World, selected: Block | null, holding: boolean, seconds: number) {
    this.sync(world);
    const parent = selected ? this.meshes.get(selected)! : null;
    if (this.outline.parent !== parent) {
      this.outline.removeFromParent();
      if (selected) { this.outlineAround(selected); parent!.add(this.outline); }
    }
    // Follow the tower as it grows, but hold still while a block is being placed.
    if (!holding) {
      const lift = Math.max(1.2, world.height() * 0.5) - this.controls.target.y;
      const move = lift * Math.min(1, seconds * 2);
      this.controls.target.y += move;
      this.camera.position.y += move;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** The line of sight through a point on the screen. */
  ray(x: number, y: number): { origin: Vector3; direction: Vector3 } {
    const caster = new Raycaster();
    caster.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    return caster.ray;
  }

  /** Where a point in the world appears on the screen. */
  project(point: Vector3): Vector2 {
    const p = point.clone().project(this.camera);
    return new Vector2(((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight);
  }

  /** A picture of one block for a button. */
  picture(shape: ShapeId, material: MaterialId, color: string, size = shapeOf(shape).size): string {
    const geometry = shapeOf(shape).geometry(size);
    applyBoxUV(geometry, size);
    const mesh = new Mesh(geometry, makeMaterial(material, color));
    const scene = new Scene();
    scene.environment = this.scene.environment;
    scene.environmentIntensity = 0.6;
    const sun = new DirectionalLight('#fff', 2.6);
    sun.position.set(-3, 5, 4);
    scene.add(mesh, sun, new HemisphereLight('#ffffff', '#ffe3c2', 1));
    const camera = new PerspectiveCamera(24, 1);
    geometry.computeBoundingSphere();
    camera.position.set(0.55, 0.5, 1).setLength(geometry.boundingSphere!.radius * 5.2);
    camera.lookAt(0, 0, 0);

    const ratio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(160, 160, false);
    this.renderer.render(scene, camera);
    const url = this.canvas.toDataURL();
    this.renderer.setPixelRatio(ratio);
    this.resize();
    geometry.dispose();
    mesh.material.dispose();
    return url;
  }
}
