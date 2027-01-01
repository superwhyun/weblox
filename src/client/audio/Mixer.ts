import type { Vec3 } from "../../shared/vec.ts";
import { CUES, type Cue, type CueName } from "./cues.ts";
import { arenaEcho, brightnessAt, echoAt, loudnessAt } from "./space.ts";

const MASTER_VOLUME = 0.8;
const FADE_SECONDS = 0.03;
/** Below this level the last stage changes nothing. Above it, peaks are rounded off instead of cut. */
const SOFT_KNEE = 0.8;

interface Voice { source: AudioBufferSourceNode; gain: GainNode; }

/** Keeps every peak below full scale, however many sounds meet. */
function softLimit(): Float32Array<ArrayBuffer> {
  const points = 4097;
  const room = 1 - SOFT_KNEE;
  return Float32Array.from({ length: points }, (_, i) => {
    const x = (i / (points - 1)) * 2 - 1;
    const over = Math.abs(x) - SOFT_KNEE;
    return over <= 0 ? x : Math.sign(x) * (SOFT_KNEE + room * 0.95 * Math.tanh(over / room));
  });
}

/**
 * Plays recordings in the space around the listener.
 * It takes any audio context, so the same mix can be rendered offline and measured.
 */
export class Mixer {
  /** For sounds that belong to the screen, not to a place. */
  readonly input: GainNode;
  private readonly echo: ConvolverNode;
  private readonly voices = new Map<CueName, Voice[]>();
  private readonly turn = new Map<CueName, number>();
  private ear: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(private readonly ctx: BaseAudioContext, private readonly samples: ReadonlyMap<string, AudioBuffer>) {
    this.input = ctx.createGain();
    this.input.gain.value = MASTER_VOLUME;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -12;
    glue.knee.value = 8;
    glue.ratio.value = 6;
    glue.attack.value = 0.002;
    glue.release.value = 0.14;
    const limit = ctx.createWaveShaper();
    limit.curve = softLimit();
    this.input.connect(glue).connect(limit).connect(ctx.destination);
    this.echo = ctx.createConvolver();
    this.echo.buffer = arenaEcho(ctx);
    this.echo.connect(this.input);
  }

  /** Moves the ears. Yaw 0 looks along -Z. */
  listen(at: Vec3, yaw: number): void {
    this.ear = { x: at.x, y: at.y, z: at.z };
    const { listener } = this.ctx;
    const forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    if (!listener.positionX) {
      // Firefox only has the older calls.
      listener.setPosition(at.x, at.y, at.z);
      listener.setOrientation(forward.x, 0, forward.z, 0, 1, 0);
      return;
    }
    listener.positionX.value = at.x;
    listener.positionY.value = at.y;
    listener.positionZ.value = at.z;
    listener.forwardX.value = forward.x;
    listener.forwardY.value = 0;
    listener.forwardZ.value = forward.z;
  }

  /** Without a place, the sound comes from the player. */
  play(name: CueName, at?: Vec3, when = this.ctx.currentTime): void {
    const cue: Cue = CUES[name];
    const turn = this.turn.get(name) ?? 0;
    this.turn.set(name, turn + 1);
    const buffer = this.samples.get(cue.takes[turn % cue.takes.length]!);
    // Still loading, or failed to load, which the loader has reported.
    if (!buffer) { return; }

    const metres = at ? Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z) : 0;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (Math.random() * 2 - 1) * cue.drift;
    const gain = this.ctx.createGain();
    gain.gain.value = cue.gain * loudnessAt(metres);
    const placed = at ? this.place(source, at, metres) : source;
    placed.connect(gain).connect(this.input);
    const wet = this.ctx.createGain();
    wet.gain.value = echoAt(cue.echo, metres);
    gain.connect(wet).connect(this.echo);
    source.start(when);
    this.hold(name, { source, gain }, cue.voices, when);
  }

  stop(name: CueName): void {
    for (const voice of this.voices.get(name) ?? []) { this.fade(voice, this.ctx.currentTime); }
    this.voices.delete(name);
  }

  private place(source: AudioNode, at: Vec3, metres: number): AudioNode {
    const air = this.ctx.createBiquadFilter();
    air.type = "lowpass";
    air.frequency.value = Math.min(brightnessAt(metres), this.ctx.sampleRate * 0.45);
    // Only for the direction. Distance is handled above, so that it stays the same in every browser.
    const panner = new PannerNode(this.ctx, {
      panningModel: "HRTF", rolloffFactor: 0, positionX: at.x, positionY: at.y, positionZ: at.z,
    });
    return source.connect(air).connect(panner);
  }

  private hold(name: CueName, voice: Voice, most: number, when: number): void {
    const playing = [...(this.voices.get(name) ?? []), voice];
    for (const old of playing.slice(0, -most)) { this.fade(old, when); }
    this.voices.set(name, playing.slice(-most));
    voice.source.onended = () => {
      this.voices.set(name, (this.voices.get(name) ?? []).filter((v) => v !== voice));
    };
  }

  private fade({ source, gain }: Voice, when: number): void {
    gain.gain.setValueAtTime(gain.gain.value, when);
    gain.gain.linearRampToValueAtTime(0, when + FADE_SECONDS);
    source.stop(when + FADE_SECONDS);
  }
}
