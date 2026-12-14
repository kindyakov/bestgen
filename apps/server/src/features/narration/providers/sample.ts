import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "@hono/zod-openapi";
import { writeProjectFile } from "../../projects/project-files";
import { digest } from "../../../infrastructure/digests";
import { synthesizeSpeech } from "./synthesis";
import { scheduleNarrationRequest } from "./queue";
import {
  narrationSettingsInput,
  settingsDirectory,
  speechProviderForSettings,
} from "./settings/studio";
import { effectiveSpeechSelection } from "./settings/variant";
export const narrationSampleInput = narrationSettingsInput.extend({
  text: z.string().trim().max(1000).optional(),
  allowSynthesis: z.boolean().optional(),
});
const sampleAudio = z.object({
  audioBase64: z.string(),
  audioMime: z.enum(["audio/mpeg", "audio/wav"]),
});
const sampleMetadata = z.object({
  provider: z.string(),
  model: z.string(),
  voice: z.string(),
  instructions: z.string().optional(),
  text: z.string(),
});
export const savedSample = sampleMetadata.extend({ id: z.string(), ...sampleAudio.shape });
const sampleFilename = /^[a-f0-9]{64}\.json$/;

export async function readSavedNarrationSample(id: string) {
  const file = id + ".json";
  if (!sampleFilename.test(file)) return;
  try {
    const data = JSON.parse(
      await readFile(join(settingsDirectory(), "narration-samples", file), "utf8"),
    );
    const parsed = savedSample.safeParse({ ...data, id });
    if (parsed.success) return parsed.data;
  } catch {
    return undefined;
  }
}

export async function savedNarrationSamples() {
  const directory = join(settingsDirectory(), "narration-samples");
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const samples = await Promise.all(
    files
      .filter((file) => sampleFilename.test(file))
      .map((file) => readSavedNarrationSample(file.slice(0, -5))),
  );
  return samples.filter((sample) => sample !== undefined);
}
type SampleAudio = z.infer<typeof sampleAudio>;
const sampleVoice = z.object({ model: z.string(), voice: z.string() });
export const narrationSampleOutput = z
  .discriminatedUnion("status", [
    sampleVoice.extend({ status: z.literal("confirmation-required") }),
    sampleVoice.extend({
      status: z.literal("ready"),
      cached: z.boolean(),
      ...sampleAudio.shape,
    }),
  ])
  .openapi("NarrationSample");

const activeSamples = new Map<string, Promise<SampleAudio & { cached: boolean }>>();
const defaultText = "Проверка озвучки.";

export function isNarrationSampleActive(path: string) {
  return activeSamples.has(path);
}

async function loadSample(directory: string, file: string) {
  try {
    const stored = JSON.parse(await readFile(join(directory, file), "utf8"));
    const audio = sampleAudio.safeParse(stored);
    if (audio.success) return audio.data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError))
      throw error;
  }
}

export async function playNarrationSample(
  { text: customText, allowSynthesis, ...input }: z.infer<typeof narrationSampleInput>,
  signal: AbortSignal,
) {
  const directory = settingsDirectory();
  const settings = await speechProviderForSettings({
    ...input,
    instructions: input.instructions ?? "",
  });
  const { model, voice } = settings;
  const text = customText || defaultText;
  const metadata = { ...effectiveSpeechSelection(settings), text };
  const file = `narration-samples/${digest(JSON.stringify(metadata))}.json`;
  if (!allowSynthesis) {
    const cached = await loadSample(directory, file);
    return cached
      ? ({ status: "ready", model, voice, cached: true, ...cached } as const)
      : ({ status: "confirmation-required", model, voice } as const);
  }

  const cachePath = join(directory, file);
  let task = activeSamples.get(cachePath);
  if (!task) {
    task = (async () => {
      const cached = await loadSample(directory, file);
      if (cached) return { ...cached, cached: true };
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
      const { bytes, extension } = await scheduleNarrationRequest(settings.id, requestSignal, () =>
        synthesizeSpeech(text, fetch, settings, requestSignal),
      );
      const audio: SampleAudio = {
        audioBase64: Buffer.from(bytes).toString("base64"),
        audioMime: extension === "wav" ? "audio/wav" : "audio/mpeg",
      };
      if (!(await writeProjectFile(directory, file, JSON.stringify({ ...audio, ...metadata }))))
        throw new Error("Не удалось сохранить образец голоса.");
      return { ...audio, cached: false };
    })().finally(() => activeSamples.delete(cachePath));
    activeSamples.set(cachePath, task);
  }
  return { status: "ready", model, voice, ...(await task) } as const;
}
