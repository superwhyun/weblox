/**
 * Renders busy moments through the real mixer and measures them. Needs the development server:
 *   npx vite --port 5190 & BASE=http://localhost:5190 npm run test:e2e:sounds
 */
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5173";
const FULL_SCALE = 0.999;
const CLEAR_DIP = 8;

interface Play { cue: string; at: number; from?: { x: number; y: number; z: number }; }
const burst = (cue: string, count: number, gap: number, from?: Play["from"]): Play[] =>
  Array.from({ length: count }, (_, i) => ({ cue, at: i * gap, ...(from ? { from } : {}) }));
const FOE = { x: 6, y: 0, z: -6 };
const ALL_SINGLE = ["rifle", "pistol", "shotgun", "sniper", "smg", "launcher", "explosion", "knife", "katana", "hammer", "throwing", "hitBody", "hitHead", "kill", "hurt",
  "reloadRifle", "reloadPistol", "reloadShotgun", "reloadSniper", "reloadLauncher", "reloadSmg"];
const SCENES: Record<string, Play[]> = {
  ...Object.fromEntries(ALL_SINGLE.map((cue) => [cue, burst(cue, 1, 0)])),
  "rifle x15": burst("rifle", 15, 0.1),
  "smg x24": burst("smg", 24, 1 / 15),
  "shotgun x6": burst("shotgun", 6, 0.3167),
  "two smgs, hits, explosion": [...burst("smg", 24, 1 / 15), ...burst("smg", 24, 1 / 15, FOE), ...burst("hitBody", 12, 0.133), ...burst("hurt", 6, 0.25), { cue: "explosion", at: 0.5, from: { x: 1, y: 0, z: -1 } }],
  "two shotguns and a rocket": [...burst("shotgun", 6, 0.3167), ...burst("shotgun", 6, 0.3167, FOE), { cue: "explosion", at: 0.6, from: { x: 0, y: 0, z: -2 } }],
};
const PLACES: Record<string, Play["from"]> = {
  "foe 5 m": { x: 0, y: 0, z: -5 }, "foe 20 m": { x: 0, y: 0, z: -20 }, "foe 45 m": { x: 0, y: 0, z: -45 }, "foe left": { x: -10, y: 0, z: 0 }, "foe right": { x: 10, y: 0, z: 0 },
};
for (const [name, from] of Object.entries(PLACES)) { SCENES[`rifle, ${name}`] = burst("rifle", 1, 0, from); }

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") { errors.push(m.text()); } });
  // tsx wraps named functions in a helper that the page does not have.
  await page.addInitScript("globalThis.__name = (f) => f");
  await page.goto(`${BASE}/sounds.html`, { waitUntil: "networkidle" });
  const results = await page.evaluate(async (scenes) => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const { Mixer } = await load("/src/client/audio/Mixer.ts");
    const { downloadSamples, decodeSamples } = await load("/src/client/audio/samples.ts");
    const files = await downloadSamples();
    const samples = new Map<string, AudioBuffer>();
    await decodeSamples(new OfflineAudioContext(1, 1, 48_000), files, samples);
    return Promise.all(Object.entries(scenes).map(async ([name, plays]) => {
      const ctx = new OfflineAudioContext(2, 48_000 * 4, 48_000);
      const mixer = new Mixer(ctx, samples);
      for (const { cue, at, from } of [...plays].sort((a, b) => a.at - b.at)) { mixer.play(cue, from, at); }
      const out = await ctx.startRendering();
      const sides = [0, 1].map((c) => out.getChannelData(c));
      const rms = (data: Float32Array): number => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
      const peak = Math.max(...sides.map((d) => d.reduce((most, v) => Math.max(most, Math.abs(v)), 0)));
      // The loudest tenth of a second says more about loudness than the whole scene.
      let loudest = 0;
      for (let i = 0; i < out.length; i += 2400) { loudest = Math.max(loudest, rms(sides[0]!.subarray(i, i + 4800)), rms(sides[1]!.subarray(i, i + 4800))); }
      const rounded = sides[0]!.reduce((n, v) => n + (Math.abs(v) > 0.8 ? 1 : 0), 0) / 48;
      // Between two shots of a burst the sound has to drop, or the burst becomes one long noise.
      const gap = plays.length > 1 && new Set(plays.map((p) => p.cue)).size === 1 ? plays[1]!.at - plays[0]!.at : 0;
      const dips = plays.slice(2, -1).map(({ at }) => {
        const levels = Array.from({ length: Math.floor(gap / 0.01) }, (_, i) => rms(sides[0]!.subarray(Math.round((at + i * 0.01) * 48_000), Math.round((at + (i + 1) * 0.01) * 48_000))));
        return 20 * Math.log10(Math.max(...levels) / Math.max(Math.min(...levels), 1e-6));
      }).sort((a, b) => a - b);
      const dip = gap > 0 ? dips[Math.floor(dips.length / 2)]! : null;
      return { name, dip, peak, loudest, left: rms(sides[0]!), right: rms(sides[1]!), rounded };
    }));
  }, SCENES);
  const dB = (v: number): string => (20 * Math.log10(Math.max(v, 1e-6))).toFixed(1).padStart(6);
  console.log("peak dB | loudest 0.1 s dB | left dB | right dB | ms in the limiter");
  for (const r of results) { console.log(dB(r.peak), dB(r.loudest), dB(r.left), dB(r.right), r.rounded.toFixed(1).padStart(6), r.name, r.dip === null ? "" : `(drops ${r.dip.toFixed(1)} dB between shots)`); }

  const failures = [
    ...errors,
    ...results.filter((r) => r.peak >= FULL_SCALE).map((r) => `${r.name} clips`),
    ...results.filter((r) => r.dip !== null && r.dip < CLEAR_DIP).map((r) => `${r.name} blurs into one noise`),
    ...results.filter((r) => r.peak < 0.02).map((r) => `${r.name} is silent`),
  ];
  const side = (name: string) => results.find((r) => r.name === `rifle, ${name}`)!;
  if (side("foe left").left <= side("foe left").right) { failures.push("left is not on the left"); }
  if (side("foe right").right <= side("foe right").left) { failures.push("right is not on the right"); }
  if (side("foe 5 m").loudest <= side("foe 45 m").loudest) { failures.push("distance does not make it quieter"); }
  if (failures.length > 0) { console.error(failures.join("\n")); process.exitCode = 1; } else { console.log("ok"); }
} finally {
  await browser.close();
}
