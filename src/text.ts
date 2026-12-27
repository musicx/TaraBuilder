import type { MaterialId } from './materials';
import type { ShapeId, SizeLabel } from './shapes';

/** Every word on the screen. Both languages must fill in all of it. */
export interface Text {
  /** The language button names the language it switches to. */
  otherLanguage: string;
  shapes: Record<ShapeId, string>;
  materials: Record<MaterialId, string>;
  sizes: Record<SizeLabel, string>;
  tabs: Record<'color' | 'material' | 'size' | 'nature', string>;
  actions: Record<'turn' | 'flip' | 'copy' | 'remove', string>;
  /** The two ends of each slider. */
  nature: Record<'density' | 'friction' | 'bounce', [low: string, high: string]>;
  hints: Record<'start' | 'full', string>;
  moreColors: string;
  smaller: string;
  bigger: string;
  putBack: string;
  shelf: string;
  panel: string;
  undo: string;
  clear: string;
  sound: string;
}

export const TEXT = {
  en: {
    otherLanguage: '中文',
    shapes: {
      cube: 'Cube', plank: 'Plank', cylinder: 'Cylinder', ball: 'Ball', cone: 'Cone', pyramid: 'Pyramid',
      roof: 'Roof', ramp: 'Ramp', arch: 'Arch', half: 'Half circle', star: 'Star', heart: 'Heart',
    },
    materials: { wood: 'Wood', stone: 'Stone', metal: 'Metal', rubber: 'Rubber', ice: 'Ice', foam: 'Sponge' },
    sizes: { length: 'Length', height: 'Height', depth: 'Depth', width: 'Width', base: 'Base', size: 'Size' },
    tabs: { color: 'Color', material: 'Material', size: 'Size', nature: 'Powers' },
    actions: { turn: 'Turn', flip: 'Flip', copy: 'Copy', remove: 'Remove' },
    nature: { density: ['Light', 'Heavy'], friction: ['Slippery', 'Grippy'], bounce: ['Hard', 'Bouncy'] },
    hints: { start: 'Drag blocks onto the mat and build!', full: 'No blocks left! Put a few back first.' },
    moreColors: 'More colors',
    smaller: 'Smaller',
    bigger: 'Bigger',
    putBack: 'Put back',
    shelf: 'Block shelf',
    panel: 'Change this block',
    undo: 'Undo',
    clear: 'Clear all',
    sound: 'Sound',
  },
  'zh-CN': {
    otherLanguage: 'EN',
    shapes: {
      cube: '方块', plank: '长板', cylinder: '圆柱', ball: '圆球', cone: '圆锥', pyramid: '金字塔',
      roof: '屋顶', ramp: '斜坡', arch: '拱门', half: '半圆', star: '星星', heart: '爱心',
    },
    materials: { wood: '木头', stone: '石头', metal: '金属', rubber: '橡胶', ice: '冰块', foam: '海绵' },
    sizes: { length: '长', height: '高', depth: '厚', width: '粗细', base: '底边', size: '大小' },
    tabs: { color: '颜色', material: '材料', size: '大小', nature: '本领' },
    actions: { turn: '转一转', flip: '翻一翻', copy: '再来一个', remove: '收走' },
    nature: { density: ['轻飘飘', '重沉沉'], friction: ['滑溜溜', '粗糙糙'], bounce: ['硬邦邦', '弹弹弹'] },
    hints: { start: '把积木拖到垫子上，搭一搭！', full: '积木用完啦，先收走几块吧' },
    moreColors: '别的颜色',
    smaller: '小一点',
    bigger: '大一点',
    putBack: '放回来',
    shelf: '积木架',
    panel: '改积木',
    undo: '退一步',
    clear: '全部收走',
    sound: '声音',
  },
} satisfies Record<string, Text>;

export type Language = keyof typeof TEXT;
