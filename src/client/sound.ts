import { Arm } from "../shared/weapons.ts";

const MASTER_VOLUME = 0.35;

/** All sounds are synthesised, so the game ships no audio files. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  /** Browsers allow audio only after a user gesture, so call this from a click. */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.out = ctx.createGain();
    this.out.gain.value = MASTER_VOLUME;
    this.out.connect(ctx.destination);
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) { data[i] = Math.random() * 2 - 1; }
    this.ctx = ctx;
  }

  shot(arm: number, volume = 1): void {
    if (arm === Arm.RIFLE) { this.noise(0.12, 2400, 0.7 * volume); this.tone("square", 170, 60, 0.08, 0.35 * volume); }
    if (arm === Arm.PISTOL) { this.noise(0.16, 1700, 0.8 * volume); this.tone("square", 240, 50, 0.1, 0.45 * volume); }
    if (arm === Arm.KNIFE || arm === Arm.KATANA) { this.noise(0.14, 900, 0.5 * volume); }
    if (arm === Arm.SHOTGUN) { this.noise(0.34, 1100, 1.3 * volume); this.tone("square", 120, 36, 0.2, 0.6 * volume); this.tone("square", 300, 460, 0.05, 0.14 * volume, 0.12); }
    if (arm === Arm.SNIPER) { this.noise(0.5, 3200, 1.1 * volume); this.tone("sawtooth", 320, 40, 0.3, 0.6 * volume); }
    if (arm === Arm.LAUNCHER) { this.noise(0.55, 800, 1 * volume); this.tone("sine", 90, 240, 0.35, 0.6 * volume); }
    if (arm === Arm.SMG) { this.noise(0.07, 3000, 0.55 * volume); this.tone("square", 260, 110, 0.05, 0.25 * volume); }
    if (arm === Arm.HAMMER) { this.noise(0.3, 480, 0.9 * volume); this.tone("sine", 130, 60, 0.22, 0.4 * volume); }
  }
  throwing(): void { this.noise(0.18, 600, 0.4); }
  explosion(volume = 1): void { this.noise(0.9, 420, 1.6 * volume); this.tone("sine", 110, 28, 0.6, 1.2 * volume); }
  hit(head: boolean): void { this.tone("triangle", head ? 1500 : 900, head ? 1900 : 700, 0.07, 0.6); }
  kill(): void { this.tone("triangle", 700, 1400, 0.2, 0.7); }
  hurt(): void { this.tone("sawtooth", 190, 90, 0.14, 0.5); }
  reload(): void { this.tone("square", 420, 300, 0.04, 0.2); this.tone("square", 300, 520, 0.05, 0.2, 0.18); }
  step(): void { this.noise(0.05, 380, 0.16); }
  healing(): void { this.noise(0.3, 1500, 0.3); this.noise(0.25, 900, 0.25); }
  healed(): void { this.tone("triangle", 520, 780, 0.14, 0.5); this.tone("triangle", 780, 1170, 0.2, 0.5, 0.12); }
  dash(volume = 1): void { this.noise(0.28, 1900, 0.7 * volume); this.tone("sine", 240, 620, 0.16, 0.3 * volume); }
  slide(): void { this.noise(0.4, 700, 0.35); }
  beep(high: boolean): void { this.tone("triangle", high ? 1040 : 620, high ? 1040 : 620, high ? 0.3 : 0.1, 0.5); }

  private envelope(volume: number, duration: number, delay: number): [GainNode, number] {
    const gain = this.ctx!.createGain();
    const start = this.ctx!.currentTime + delay;
    gain.gain.setValueAtTime(Math.max(volume, 0.0002), start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    gain.connect(this.out!);
    return [gain, start];
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, volume: number, delay = 0): void {
    if (!this.ctx) { return; }
    const [gain, start] = this.envelope(volume, duration, delay);
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + duration);
  }

  private noise(duration: number, cutoff: number, volume: number): void {
    if (!this.ctx) { return; }
    const [gain, start] = this.envelope(volume, duration, 0);
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    source.connect(filter).connect(gain);
    source.start(start, Math.random() * 0.1, duration);
  }
}
