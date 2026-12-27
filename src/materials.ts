/** Real-world character of each material. Density is relative to water; `natural` is its usual colour. */
export const MATERIALS = {
  wood: { natural: '#d9a05f', density: 0.6, friction: 0.6, bounce: 0.2 },
  stone: { natural: '#a9a6a3', density: 2.5, friction: 0.7, bounce: 0.05 },
  metal: { natural: '#c3ccd6', density: 7.8, friction: 0.4, bounce: 0.15 },
  rubber: { natural: '#f0605a', density: 1.2, friction: 1, bounce: 0.8 },
  ice: { natural: '#9fdcff', density: 0.9, friction: 0.03, bounce: 0.05 },
  foam: { natural: '#ffd44a', density: 0.1, friction: 0.8, bounce: 0.3 },
} as const;

export type MaterialId = keyof typeof MATERIALS;

export const COLORS = [
  '#ef4a3c', '#ff8b2b', '#ffcf33', '#62c04e',
  '#1fb5a3', '#3fa7f2', '#3557c9', '#8c55d6',
  '#ff82b5', '#fffaf0', '#b97b45', '#43404f',
];
