import { CUE_NAMES, CUES } from "./cues.ts";

const urls = import.meta.glob<string>("./samples/*.mp3", { eager: true, query: "?url", import: "default" });
/** MP3 puts a short silence in front, which would make every shot late. */
const SILENCE = 0.004;

const download = async (take: string): Promise<[string, ArrayBuffer]> => {
  const url = urls[`./samples/${take}.mp3`];
  if (!url) { throw new Error(`no such sound: ${take}`); }
  const response = await fetch(url);
  if (!response.ok) { throw new Error(`${response.status} for ${url}`); }
  return [take, await response.arrayBuffer()];
};

/** Fetches every file once. Downloading needs no audio context, so it can start before the first click. */
export const downloadSamples = (): Promise<PromiseSettledResult<[string, ArrayBuffer]>[]> =>
  Promise.allSettled([...new Set(CUE_NAMES.flatMap((name) => CUES[name].takes))].map(download));

function withoutLead(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBuffer {
  const data = buffer.getChannelData(0);
  const start = Math.max(0, data.findIndex((v) => Math.abs(v) > SILENCE));
  if (start === 0) { return buffer; }
  const trimmed = ctx.createBuffer(1, data.length - start, buffer.sampleRate);
  trimmed.copyToChannel(data.subarray(start), 0);
  return trimmed;
}

/** Decodes into `samples` one by one, so that the game can start before all are ready. */
export async function decodeSamples(ctx: BaseAudioContext, files: PromiseSettledResult<[string, ArrayBuffer]>[], samples: Map<string, AudioBuffer>): Promise<void> {
  await Promise.all(files.map(async (file) => {
    try {
      if (file.status === "rejected") { throw file.reason; }
      const [take, bytes] = file.value;
      // Decoding takes the bytes away, and a second context may need them.
      samples.set(take, withoutLead(ctx, await ctx.decodeAudioData(bytes.slice(0))));
    } catch (error) {
      console.error("sound failed to load", error);
    }
  }));
}
