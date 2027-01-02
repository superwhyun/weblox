import type { Vec3 } from "../shared/vec.ts";
import { ATTACK_CUES, RELOAD_CUES, type CueName } from "./audio/cues.ts";
import { Mixer } from "./audio/Mixer.ts";
import { decodeSamples, downloadSamples } from "./audio/samples.ts";

const SYNTH_VOLUME = 0.35;
const RELOADS = Object.values(RELOAD_CUES) as CueName[];

/** Weapons, explosions, and hits are recordings. Signals and movement are synthesised. */
export class Sound {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private out: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly files = downloadSamples();

  /** Browsers allow audio only after a user gesture, so call this from a click. */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const samples = new Map<string, AudioBuffer>();
    this.mixer = new Mixer(ctx, samples);
    void this.files.then((files) => decodeSamples(ctx, files, samples));
    this.out = ctx.createGain();
    this.out.gain.value = SYNTH_VOLUME;
    this.out.connect(this.mixer.input);
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) { data[i] = Math.random() * 2 - 1; }
    this.ctx = ctx;
  }

  /** Where the player's head is, so that other sounds come from the right side. */
  listen(at: Vec3, yaw: number): void { this.mixer?.listen(at, yaw); }

  /** An attack by the player, or by someone else at a place. */
  shot(arm: number, at?: Vec3): void {
    const cue = ATTACK_CUES[arm];
    if (cue) { this.mixer?.play(cue, at); }
  }
  /** A hit on a shield, or the end of it. */
  clang(broke: boolean, volume = 1): void {
    this.tone("square", 1450, 1180, 0.09, 0.16 * volume);
    this.tone("triangle", 620, 480, 0.16, 0.5 * volume);
    this.noise(0.06, 5200, 0.4 * volume);
    if (!broke) { return; }
    this.noise(0.45, 3600, 0.9 * volume);
    for (const [i, pitch] of [2100, 1650, 2500].entries()) { this.tone("triangle", pitch, pitch * 0.6, 0.18, 0.35 * volume, 0.04 + i * 0.06); }
  }
  throwing(): void { this.mixer?.play("throwing"); }
  explosion(at: Vec3): void { this.mixer?.play("explosion", at); }
  hit(head: boolean): void { this.mixer?.play(head ? "hitHead" : "hitBody"); }
  kill(): void { this.mixer?.play("kill"); }
  hurt(): void { this.mixer?.play("hurt"); }
  reload(arm: number): void {
    const cue = RELOAD_CUES[arm];
    if (cue) { this.mixer?.play(cue); }
  }
  /** Changing weapons or dying breaks off a reload. */
  stopReload(): void { for (const cue of RELOADS) { this.mixer?.stop(cue); } }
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
