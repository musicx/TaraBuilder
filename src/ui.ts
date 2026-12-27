import { COLORS, MATERIALS, type MaterialId } from './materials';
import { MAX_SIZE, MIN_SIZE, resized, scaled, shapeOf, SHAPES, SIZE_STEP, type ShapeId } from './shapes';
import { TEXT, type Language, type Text } from './text';
import type { BlockData } from './world';

const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  undo: icon('<path d="M9 5 4 10l5 5"/><path d="M4 10h10a5.5 5.5 0 0 1 0 11h-3"/>'),
  clear: icon('<path d="M3 10h18l-2 10H5z"/><path d="M12 2v5m-3-2.5 3 3 3-3"/>'),
  soundOn: icon('<path d="M4 9.5h4l5-4.5v14l-5-4.5H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>'),
  soundOff: icon('<path d="M4 9.5h4l5-4.5v14l-5-4.5H4z"/><path d="m17 9.5 5 5m0-5-5 5"/>'),
  turn: icon('<ellipse cx="12" cy="13" rx="9" ry="4.5"/><path d="m13 14.5 3.5 3-3.5 3"/>'),
  flip: icon('<path d="M4 20v-7h7v7z"/><path d="M8 8a7 7 0 0 1 12 5v4"/><path d="m17 14.5 3 3 3-3"/>'),
  copy: icon('<rect x="3.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M8.5 4.5h9a3 3 0 0 1 3 3v9"/>'),
  remove: icon('<path d="M4 7h16M9.5 7V4h5v3M6 7l1 13.5h10L18 7M10 11v6m4-6v6"/>'),
};

type Tab = keyof Text['tabs'];
type Action = keyof Text['actions'];
type Hint = keyof Text['hints'];

/** Sliders for how a block behaves. Weight is spread by ratio, so foam and metal both get room. */
const NATURE = [
  { key: 'density', toValue: (t: number) => 0.1 * 100 ** t, toSlider: (v: number) => Math.log(v / 0.1) / Math.log(100) },
  { key: 'friction', toValue: (t: number) => t, toSlider: (v: number) => v },
  { key: 'bounce', toValue: (t: number) => t * 0.9, toSlider: (v: number) => v / 0.9 },
] as const;

export interface Handlers {
  /** A shape button was pressed: a tap or the start of a drag. */
  grabShape(shape: ShapeId, event: PointerEvent): void;
  /** Called while an edit is in progress; `done` marks the end of one undoable change. */
  edit(change: Partial<BlockData>, done: boolean): void;
  act(action: Action): void;
  undo(): void;
  clear(): void;
  toggleSound(): boolean;
  languageChosen(language: Language): void;
}

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export class UI {
  readonly shelf = $('#shelf');
  private readonly panel = $('#panel');
  private readonly page = $('#page');
  private readonly hint = $('#hint');
  private tab: Tab = 'color';
  private data: BlockData | null = null;
  private message: Hint | null = null;
  private hintTimer = 0;
  private text: Text;
  /** Fills in the words on everything that stays on the screen. */
  private readonly captions: ((text: Text) => void)[] = [];

  constructor(
    private readonly handlers: Handlers,
    shapePictures: Record<ShapeId, string>,
    private readonly materialPictures: Record<MaterialId, string>,
    muted: boolean,
    private language: Language,
  ) {
    this.text = TEXT[language];
    for (const id of Object.keys(SHAPES) as ShapeId[]) {
      const button = document.createElement('button');
      button.innerHTML = `<img src="${shapePictures[id]}" alt="" draggable="false"><span></span>`;
      this.captions.push((text) => { button.lastElementChild!.textContent = text.shapes[id]; });
      button.addEventListener('pointerdown', (event) => handlers.grabShape(id, event));
      $('#shapes').append(button);
    }

    for (const action of ['turn', 'flip', 'copy', 'remove'] as const) {
      const button = $(`[data-act=${action}]`);
      button.innerHTML = `${ICONS[action]}<span></span>`;
      this.captions.push((text) => { button.lastElementChild!.textContent = text.actions[action]; });
      button.addEventListener('click', () => handlers.act(action));
    }

    const sound = $('[data-tool=sound]');
    const showSound = (off: boolean) => { sound.innerHTML = off ? ICONS.soundOff : ICONS.soundOn; };
    showSound(muted);
    sound.addEventListener('click', () => showSound(handlers.toggleSound()));
    $('[data-tool=undo]').innerHTML = ICONS.undo;
    $('[data-tool=undo]').addEventListener('click', handlers.undo);
    $('[data-tool=clear]').innerHTML = ICONS.clear;
    $('[data-tool=clear]').addEventListener('click', handlers.clear);
    const other = $('[data-tool=language]');
    other.addEventListener('click', () => {
      this.language = this.language === 'en' ? 'zh-CN' : 'en';
      this.text = TEXT[this.language];
      this.translate();
      handlers.languageChosen(this.language);
    });

    for (const id of ['color', 'material', 'size', 'nature'] as const) {
      const button = document.createElement('button');
      button.dataset.tab = id;
      button.addEventListener('click', () => { this.tab = id; this.draw(); });
      this.captions.push((text) => { button.textContent = text.tabs[id]; });
      $('#tabs').append(button);
    }

    this.captions.push((text) => {
      other.textContent = text.otherLanguage;
      $('#putback').textContent = text.putBack;
      this.shelf.ariaLabel = text.shelf;
      this.panel.ariaLabel = text.panel;
      for (const tool of ['undo', 'clear', 'sound'] as const) $(`[data-tool=${tool}]`).ariaLabel = text[tool];
    });
    this.translate();
  }

  private translate() {
    document.documentElement.lang = this.language;
    for (const fill of this.captions) fill(this.text);
    this.hint.textContent = this.message && this.text.hints[this.message];
    if (this.data) this.draw();
  }

  /** Show the controls for a block, or hide them. */
  show(data: BlockData | null) {
    this.data = data;
    this.panel.hidden = !data;
    if (data) this.draw();
  }

  /** Show a hint, for a while or until the next one; null hides it. */
  say(message: Hint | null, seconds = 0) {
    clearTimeout(this.hintTimer);
    this.message = message;
    this.hint.textContent = message && this.text.hints[message];
    if (seconds) this.hintTimer = window.setTimeout(() => this.say(null), seconds * 1000);
  }

  private draw() {
    const data = this.data!;
    for (const button of $('#tabs').children) button.setAttribute('aria-pressed', String((button as HTMLElement).dataset.tab === this.tab));
    this.page.replaceChildren();
    this.page.className = this.tab;

    if (this.tab === 'color') {
      for (const color of COLORS) {
        const button = this.choice(data.color === color, () => this.handlers.edit({ color }, true));
        button.style.background = color;
        button.ariaLabel = color;
      }
      const custom = document.createElement('label');
      custom.className = 'rainbow';
      custom.setAttribute('aria-pressed', String(!COLORS.includes(data.color)));
      custom.innerHTML = `${this.text.moreColors}<input type="color" value="${data.color}">`;
      const input = custom.querySelector('input')!;
      input.addEventListener('input', () => this.handlers.edit({ color: input.value }, false));
      input.addEventListener('change', () => { this.handlers.edit({ color: input.value }, true); this.draw(); });
      this.page.append(custom);
    }

    if (this.tab === 'material') {
      for (const [id, { density, friction, bounce }] of Object.entries(MATERIALS)) {
        const material = id as MaterialId;
        const button = this.choice(data.material === material, () => this.handlers.edit({ material, density, friction, bounce }, true));
        button.innerHTML = `<img src="${this.materialPictures[material]}" alt="" draggable="false">${this.text.materials[material]}`;
      }
    }

    if (this.tab === 'size') {
      const buttons = document.createElement('div');
      for (const [label, factor] of [[this.text.smaller, 0.8], [this.text.bigger, 1.25]] as const) {
        const size = scaled(data.size, factor);
        const button = document.createElement('button');
        button.textContent = label;
        button.disabled = !size;
        button.addEventListener('click', () => { this.handlers.edit({ size: size! }, true); this.draw(); });
        buttons.append(button);
      }
      this.page.append(buttons);
      for (const { label, axes } of shapeOf(data.shape).controls) {
        this.slider(this.text.sizes[label], '', data.size[axes[0]], MIN_SIZE, MAX_SIZE, SIZE_STEP, (value) => ({ size: resized(this.data!.size, axes, value) }));
      }
    }

    if (this.tab === 'nature') {
      for (const { key, toValue, toSlider } of NATURE) {
        this.slider(...this.text.nature[key], toSlider(data[key]), 0, 1, 0.01, (t) => ({ [key]: toValue(t) }));
      }
    }
  }

  private choice(on: boolean, pick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.setAttribute('aria-pressed', String(on));
    button.addEventListener('click', () => { pick(); this.draw(); });
    this.page.append(button);
    return button;
  }

  private slider(
    from: string, to: string, value: number, min: number, max: number, step: number,
    change: (value: number) => Partial<BlockData>,
  ) {
    const label = document.createElement('label');
    label.innerHTML = `<span>${from}</span><span>${to}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
    const input = label.querySelector('input')!;
    input.addEventListener('input', () => this.handlers.edit(change(input.valueAsNumber), false));
    input.addEventListener('change', () => this.handlers.edit(change(input.valueAsNumber), true));
    this.page.append(label);
  }
}
