import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationTrack } from "@bestgen/hyperframes/editing";
import { z } from "@hono/zod-openapi";
import { writeProjectFile } from "../../../projects/project-files";
import { withProjectFileMutation } from "../../../projects/file-transaction";
import {
  readPronunciationDictionary,
  writePronunciationDictionary,
} from "../../persistence/pronunciation";
import {
  narrationSelection,
  speechModelFor,
  speechProvider,
  type NarrationSelection,
} from "./studio";
export const variantNarrationSettingsPath = ".bestgen-narration-settings.json";
const inherited = z.object({ mode: z.literal("inherit") }).strict();
const custom = z.object({ mode: z.literal("custom"), settings: narrationSelection }).strict();
const stored = z.discriminatedUnion("mode", [inherited, custom]);
export function parseVariantNarrationSettings(contents: string) {
  if (Buffer.byteLength(contents) > 16_384)
    throw new Error("Не удалось прочитать настройки озвучки варианта.");
  return stored.parse(JSON.parse(contents));
}
export const variantNarrationUpdate = z.discriminatedUnion("mode", [
  inherited,
  custom.extend({ settings: narrationSelection.optional() }),
]);
const recording = z.object({
  file: z.string(),
  duration: z.number().positive(),
  settings: narrationSelection.optional(),
});
export const variantNarrationOutput = z
  .object({
    mode: z.enum(["inherit", "custom"]),
    effective: narrationSelection.extend({ hasKey: z.boolean() }),
    recording: narrationSelection
      .partial()
      .extend({
        duration: z.number().positive(),
        settingsChanged: z.boolean(),
      })
      .optional(),
  })
  .openapi("VariantNarration");

async function loadVariantSelection(folder: string): Promise<z.infer<typeof stored>> {
  const path = join(folder, variantNarrationSettingsPath);
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return { mode: "inherit" };
  if (!info.isFile() || info.size > 16_384)
    throw new Error("Не удалось прочитать настройки озвучки варианта.");
  return parseVariantNarrationSettings(await readFile(path, "utf8"));
}

async function resolveSelection(saved: z.infer<typeof stored>) {
  return saved.mode === "custom"
    ? speechProvider(saved.settings.provider, saved.settings)
    : speechProvider();
}

export async function variantSpeechProvider(folder: string) {
  return resolveSelection(await loadVariantSelection(folder));
}

export function effectiveSpeechSelection(
  settings: Awaited<ReturnType<typeof speechProvider>>,
): NarrationSelection {
  const model = speechModelFor(settings);
  const instructions =
    (model?.capabilities.instructions ?? settings.id === "gemini")
      ? settings.instructions || undefined
      : undefined;
  return { provider: settings.id, model: settings.model, voice: settings.voice, instructions };
}

export function describeNarrationRecording(source: string, effective: NarrationSelection) {
  const track = narrationTrack(source);
  if (!track?.media) return undefined;
  const metadata = track.recording && parseRecording(track.recording);
  const active = metadata && metadata.file === track.media ? metadata : undefined;
  const duration = active?.duration ?? track.duration;
  if (!Number.isFinite(duration) || duration <= 0) return undefined;
  const settings = active?.settings;
  return {
    ...settings,
    duration,
    settingsChanged: Boolean(
      settings &&
      (settings.provider !== effective.provider ||
        settings.model !== effective.model ||
        settings.voice !== effective.voice ||
        (settings.instructions ?? "") !== (effective.instructions ?? "")),
    ),
  };
}

function parseRecording(value: string) {
  try {
    const parsed = recording.safeParse(JSON.parse(value));
    if (parsed.success) return parsed.data;
  } catch {
    // Older and manually edited compositions can have an unrecognized recording attribute.
  }
}

export function recordingSpeechSelection(source: string) {
  const track = narrationTrack(source);
  const recording = track?.recording && parseRecording(track.recording);
  if (recording && recording.file === track?.media) return recording.settings;
}

export function narrationRecording(
  file: string,
  duration: number,
  settings?: NarrationSelection,
  jobId?: string,
) {
  return JSON.stringify({ file, duration, settings, jobId });
}

export async function variantNarration(folder: string) {
  const saved = await loadVariantSelection(folder);
  const [settings, source] = await Promise.all([
    resolveSelection(saved),
    readFile(join(folder, "index.html"), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return "";
    }),
  ]);
  const effective = effectiveSpeechSelection(settings);
  return {
    mode: saved.mode,
    effective: { ...effective, hasKey: Boolean(settings.token) },
    recording: describeNarrationRecording(source, effective),
  };
}

async function writeVariantSelection(folder: string, value: z.infer<typeof stored>) {
  if (
    !(await withProjectFileMutation(folder, () =>
      writeProjectFile(folder, variantNarrationSettingsPath, JSON.stringify(value)),
    ))
  )
    throw new Error("Настройки озвучки варианта уже сохраняются.");
}

export async function saveVariantNarration(
  folder: string,
  input: z.infer<typeof variantNarrationUpdate>,
) {
  if (input.mode === "inherit") {
    await writeVariantSelection(folder, input);
  } else if (input.settings) {
    await writeVariantSelection(folder, { mode: "custom", settings: input.settings });
  } else {
    const current = await variantSpeechProvider(folder);
    const snapshot = {
      provider: current.id,
      model: current.model,
      voice: current.voice,
      instructions: current.instructions,
    };
    await writeVariantSelection(folder, { mode: "custom", settings: snapshot });
  }
  return variantNarration(folder);
}

export async function copyVariantNarration(source: string, destination: string) {
  const [saved, entries] = await Promise.all([
    loadVariantSelection(source),
    readPronunciationDictionary(source),
  ]);
  if (saved.mode === "custom") await writeVariantSelection(destination, saved);
  if (entries.length) await writePronunciationDictionary(destination, entries);
}
