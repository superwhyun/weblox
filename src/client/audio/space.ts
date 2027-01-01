/** How distance changes a sound: quieter, duller, and with more echo in proportion. */
const HALF_VOLUME_METRES = 18;
/** An opponent at the far end of the map must stay audible. */
const FAINTEST = 0.2;
const BRIGHTEST_HZ = 20_000;
const DULLEST_HZ = 2_500;
const AIR_METRES = 26;
const ECHO_METRES = 30;
const MOST_ECHO = 0.6;

export const loudnessAt = (metres: number): number => Math.max(FAINTEST, 1 / (1 + metres / HALF_VOLUME_METRES));
export const brightnessAt = (metres: number): number => Math.max(DULLEST_HZ, BRIGHTEST_HZ * Math.exp(-metres / AIR_METRES));
export const echoAt = (echo: number, metres: number): number => Math.min(MOST_ECHO, echo * (1 + metres / ECHO_METRES));

const ECHO_SECONDS = 1.1;
const ECHO_DECAY = 0.2;
/** Walls of the arena send the sound back after these delays (seconds), with these strengths. */
const REFLECTIONS: readonly (readonly [number, number])[] = [[0.023, 0.5], [0.041, 0.42], [0.067, 0.34], [0.098, 0.25], [0.142, 0.18]];

/** Impulse response of an open yard with hard walls: a few clear reflections, then a tail that gets duller. */
export function arenaEcho(ctx: BaseAudioContext): AudioBuffer {
  const { sampleRate } = ctx;
  const buffer = ctx.createBuffer(2, Math.round(sampleRate * ECHO_SECONDS), sampleRate);
  for (const channel of [0, 1]) {
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      const open = 0.5 * Math.exp(-t / 0.25) + 0.05;
      smooth += ((Math.random() * 2 - 1) - smooth) * open;
      data[i] = smooth * Math.exp(-t / ECHO_DECAY) * Math.min(1, t / 0.02);
    }
    for (const [delay, strength] of REFLECTIONS) {
      // A small offset between the ears makes the yard sound wide.
      const at = Math.round((delay + channel * 0.0031) * sampleRate);
      data[at] = data[at]! + strength;
    }
  }
  return buffer;
}
