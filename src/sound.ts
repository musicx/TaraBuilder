import type { MaterialId } from './materials';

/** How each material rings: overtone pitches, how long they last, and how much dull thud is mixed in. */
const VOICES: Record<MaterialId, { pitch: number; overtones: number[]; decay: number; thud: number }> = {
  wood: { pitch: 420, overtones: [1, 2.6], decay: 0.09, thud: 0.5 },
  stone: { pitch: 240, overtones: [1, 3.1], decay: 0.05, thud: 1 },
  metal: { pitch: 620, overtones: [1, 2.76, 5.4], decay: 0.7, thud: 0.15 },
  rubber: { pitch: 130, overtones: [1], decay: 0.16, thud: 0.3 },
  ice: { pitch: 1500, overtones: [1, 2.3], decay: 0.12, thud: 0.2 },
  foam: { pitch: 90, overtones: [1], decay: 0.05, thud: 0.35 },
};

export class Sound {
  muted = false;
  private context?: AudioContext;
  private noise?: AudioBuffer;
  private last = 0;

  /** Browsers only allow sound to start from a tap or click. */
  unlock() {
    if (this.context) { void this.context.resume(); return; }
    const context = this.context = new AudioContext();
    this.noise = context.createBuffer(1, context.sampleRate * 0.1, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  /** Knock a block of a given volume at a given speed. */
  knock(material: MaterialId, speed: number, volume: number) {
    const { context } = this;
    if (this.muted || !context || speed < 0.7 || context.currentTime - this.last < 0.03) return;
    const now = this.last = context.currentTime;
    const { pitch, overtones, decay, thud } = VOICES[material];
    const loudness = Math.min(speed / 10, 1) * 0.35;
    // Bigger blocks sound deeper: pitch falls with length, the cube root of volume.
    const base = (pitch / Math.cbrt(Math.max(volume, 0.05))) * (0.95 + Math.random() * 0.1);

    const fade = (level: number, seconds: number) => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(level, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
      gain.connect(context.destination);
      return gain;
    };
    overtones.forEach((overtone, i) => {
      const tone = context.createOscillator();
      tone.frequency.value = base * overtone;
      const seconds = decay / (i + 1) + 0.03;
      tone.connect(fade(loudness / (i + 1), seconds));
      tone.start(now);
      tone.stop(now + seconds);
    });
    const hit = context.createBufferSource();
    hit.buffer = this.noise!;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    hit.connect(filter).connect(fade(loudness * thud, 0.06));
    hit.start(now);
  }
}
