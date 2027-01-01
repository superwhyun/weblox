import "./audition.css";
import { TICK_RATE } from "../../shared/constants.ts";
import { Arm, WEAPONS } from "../../shared/weapons.ts";
import { ATTACK_CUES, CUES, RELOAD_CUES, type CueName } from "./cues.ts";
import { Mixer } from "./Mixer.ts";
import { decodeSamples, downloadSamples } from "./samples.ts";

/** A page for judging the sounds by ear: `/sounds.html` on the development server. Not part of the game build. */
interface Entry { label: string; cue: CueName; times: number; gap: number; }
const BURST = 10;
const PAUSE_SECONDS = 0.7;

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const once = (label: string, cue: CueName): Entry => ({ label, cue, times: 1, gap: 0 });
const entriesFor = (arm: number): Entry[] => {
  const { label, kind, cooldownTicks } = WEAPONS[arm]!;
  const attack = ATTACK_CUES[arm];
  const reload = RELOAD_CUES[arm];
  return [
    ...(attack ? [once(kind === "melee" ? `${label} 휘두르기` : `${label} 한 발`, attack)] : []),
    ...(attack && kind === "gun" && arm !== Arm.SNIPER
      ? [{ label: `${label} 연사`, cue: attack, times: arm === Arm.SHOTGUN ? 6 : BURST, gap: cooldownTicks / TICK_RATE }] : []),
    ...(reload ? [once(`${label} 장전`, reload)] : []),
  ];
};
const armsOf = (...kinds: string[]): number[] => WEAPONS.flatMap((w, arm) => (kinds.includes(w.kind) ? [arm] : []));
const GROUPS: readonly (readonly [string, readonly Entry[]])[] = [
  ["총", armsOf("gun").flatMap(entriesFor)],
  ["폭발", [...entriesFor(Arm.LAUNCHER), once("수류탄 던지기", "throwing"), once("폭발", "explosion")]],
  ["근접 공격", armsOf("melee").flatMap(entriesFor)],
  ["명중과 피격", [once("몸 명중", "hitBody"), once("머리 명중", "hitHead"), once("처치", "kill"), once("내가 맞음", "hurt")]],
];

const samples = new Map<string, AudioBuffer>();
const files = downloadSamples();
let sound: Promise<{ ctx: AudioContext; mixer: Mixer }> | null = null;
let timers: number[] = [];

const ready = (): NonNullable<typeof sound> => (sound ??= (async () => {
  const ctx = new AudioContext();
  await decodeSamples(ctx, await files, samples);
  return { ctx, mixer: new Mixer(ctx, samples) };
})());

function place(): { x: number; y: number; z: number } | undefined {
  if (!document.querySelector<HTMLInputElement>('input[value="foe"]')!.checked) { return undefined; }
  const metres = Number(byId<HTMLInputElement>("metres").value);
  const angle = (Number(byId<HTMLSelectElement>("side").value) * Math.PI) / 180;
  return { x: Math.sin(angle) * metres, y: 0, z: -Math.cos(angle) * metres };
}

const lengthOf = ({ cue, times, gap }: Entry): number =>
  (times - 1) * gap + Math.max(...CUES[cue].takes.map((take) => samples.get(take)?.duration ?? 0));

function stop(): void {
  timers.forEach(clearTimeout);
  timers = [];
  byId("now").textContent = "";
  document.querySelectorAll(".playing").forEach((b) => b.classList.remove("playing"));
  void sound?.then(({ mixer }) => { for (const [, list] of GROUPS) { for (const { cue } of list) { mixer.stop(cue); } } });
}

const buttons = new Map<Entry, HTMLButtonElement>();

/** Plays entries one after another. Every shot is timed by a timer, as it is in the game. */
async function play(entries: readonly Entry[]): Promise<void> {
  stop();
  const { ctx, mixer } = await ready();
  await ctx.resume();
  let start = 0;
  const later = (seconds: number, run: () => void): void => { timers.push(window.setTimeout(run, seconds * 1000)); };
  for (const entry of entries) {
    const button = buttons.get(entry)!;
    later(start, () => { button.classList.add("playing"); byId("now").textContent = `재생 중: ${entry.label}`; });
    for (let i = 0; i < entry.times; i++) { later(start + i * entry.gap, () => mixer.play(entry.cue, place())); }
    start += lengthOf(entry) + PAUSE_SECONDS;
    later(start - 0.1, () => { button.classList.remove("playing"); byId("now").textContent = ""; });
  }
}

for (const [title, entries] of GROUPS) {
  const heading = document.createElement("h2");
  heading.textContent = title;
  const row = document.createElement("div");
  row.className = "row";
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = entry.label;
    button.onclick = () => void play([entry]);
    buttons.set(entry, button);
    row.append(button);
  }
  byId("groups").append(heading, row);
}
byId("all").onclick = () => void play(GROUPS.flatMap(([, entries]) => entries));
byId("stop").onclick = stop;
const metres = byId<HTMLInputElement>("metres");
const showMetres = (): void => { byId("metres-value").textContent = `${metres.value} m`; };
metres.oninput = showMetres;
showMetres();
