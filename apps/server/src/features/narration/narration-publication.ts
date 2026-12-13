import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationCues, withNarration } from "@bestgen/hyperframes/editing";
import { applyFiles, type TurnFile } from "../agent-turns/turn-files";
import { copyProjectFile, projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import {
  clearPendingNarration,
  digest,
  loadPendingNarration,
  pendingMessage,
  savedNarration,
  savePendingNarration,
  type PendingNarration,
} from "./narration-pending";
import { requireNarrationLock } from "./narration-storage";
import { speechProvider, type NarrationSelection } from "./speech-provider";
import { resolveSpeechCues, speechWords } from "./speech-timing";
import { narrationRecording } from "./variant-narration";

export type NarrationDraft = {
  variantFolder: string;
  originalSource: string;
  originalTextVersion: string;
  changes: TurnFile[];
};

export function readComposition(folder: string) {
  return readFile(join(folder, "index.html"), "utf8");
}

export async function publishCompositionAudio(folder: string, source: string, updated: string) {
  if (!(await writeProjectFile(folder, "index.html", updated, source)))
    throw new Error("Композиция изменилась во время подключения записи. Повторите операцию.");
}

export async function stageNarrationAudio(
  folder: string,
  source: string,
  extension: "mp3" | "wav",
) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  const filename = `assets/narration/${hash.digest("hex")}.${extension}`;
  await stageAudioFile(folder, source, filename);
  return filename;
}

async function stageAudioFile(folder: string, source: string, filename: string) {
  const info = await lstat(projectPath(folder, filename), { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error("Путь к записи уже занят.");
  if (!info && !(await copyProjectFile(folder, filename, source)))
    throw new Error("Файл записи уже сохраняется.");
}

export async function publishNarration({
  folder,
  source,
  textVersion,
  spokenCue,
  audio,
  settings,
  draft,
  jobId,
  signal,
  ensureFresh,
  syncCues = true,
}: {
  folder: string;
  source: string;
  textVersion: string;
  spokenCue?: (cue: string) => string;
  audio: { path: string; duration: number };
  settings: NarrationSelection;
  draft?: NarrationDraft;
  jobId: string;
  signal: AbortSignal;
  ensureFresh: () => Promise<void>;
  syncCues?: boolean;
}) {
  const variant = draft?.variantFolder ?? folder;
  const filename = await stageNarrationAudio(variant, audio.path, "wav");
  const { duration } = audio;
  const cues = syncCues ? narrationCues(source) : [];
  const spokenCues = new Map(cues.map((cue) => [cue, spokenCue?.(cue) ?? cue]));
  const verify = async () => {
    signal.throwIfAborted();
    await ensureFresh();
    await ensureNarrationInputs(folder, source, textVersion);
    signal.throwIfAborted();
  };
  if (draft) await stageAudioFile(folder, audio.path, filename);
  if (cues.length && settings.provider === "gemini") {
    const sourceDigest = digest(draft?.originalSource ?? source);
    const previous = await loadPendingNarration(variant, source);
    const pending: PendingNarration = {
      file: filename,
      duration,
      textVersion: draft?.originalTextVersion ?? textVersion,
      sourceDigest,
      message: pendingMessage,
      settings,
      jobId,
      cuePhrases: [...spokenCues],
      cueStarts:
        previous?.file === filename && previous?.sourceDigest === sourceDigest
          ? previous.cueStarts
          : undefined,
      draft: draft && {
        source,
        changes: draft.changes.filter(({ path }) => path !== "index.html" && path !== filename),
      },
    };
    await savePendingNarration(variant, pending);
    await syncPendingNarration(
      variant,
      source,
      pending,
      await readFile(audio.path),
      await speechProvider(settings.provider, settings),
      {
        signal,
        publish: async (updated) => {
          await verify();
          await publishCompositionAudio(folder, source, updated);
        },
        timingFolder: folder,
      },
    );
  } else {
    const cueStarts = cues.length
      ? resolveSpeechCues(
          cues,
          await speechWords(
            await readFile(audio.path),
            fetch,
            await speechProvider(settings.provider, settings),
            signal,
          ),
          duration,
          spokenCues,
        )
      : new Map<string, number>();
    const timing = cues.length && (await writeTiming(folder, filename, duration, cueStarts, true));
    await verify();
    await publishCompositionAudio(
      folder,
      source,
      withNarration(
        source,
        filename,
        duration,
        syncCues ? { cueStarts, file: timing || undefined } : undefined,
        narrationRecording(filename, duration, settings, jobId),
      ),
    );
  }
  if (!draft) await clearPendingNarration(folder).catch(() => undefined);
  return filename;
}

async function ensureNarrationInputs(folder: string, source: string, version: string) {
  if ((await readBriefField(folder, "narration")).version !== version)
    throw new Error("Текст диктора изменился во время озвучки.");
  if ((await readComposition(folder)) !== source)
    throw new Error("Композиция изменилась во время озвучки.");
}

async function writeTiming(
  folder: string,
  audio: string,
  duration: number,
  starts: ReadonlyMap<string, number>,
  versioned: boolean,
) {
  const timing = JSON.stringify(
    { duration, cues: [...starts].map(([phrase, start]) => ({ phrase, start })) },
    null,
    2,
  );
  const name = versioned ? `${audio}.${digest(timing)}.timing.json` : `${audio}.timing.json`;
  if (!(await writeProjectFile(folder, name, timing)))
    throw new Error("Не удалось сохранить временные метки озвучки.");
  return name;
}

async function syncPendingNarration(
  folder: string,
  source: string,
  pending: PendingNarration,
  bytes: Uint8Array<ArrayBuffer>,
  settings: Awaited<ReturnType<typeof speechProvider>>,
  {
    signal,
    publish,
    timingFolder = folder,
  }: { signal?: AbortSignal; publish: (updated: string) => Promise<void>; timingFolder?: string },
) {
  let updated: string;
  try {
    const cues = narrationCues(source);
    const cueStarts = pending.cueStarts
      ? new Map(pending.cueStarts)
      : resolveSpeechCues(
          cues,
          await speechWords(bytes, fetch, settings, signal),
          pending.duration,
          new Map(pending.cuePhrases),
        );
    pending = { ...pending, cueStarts: [...cueStarts] };
    const file = await writeTiming(timingFolder, pending.file, pending.duration, cueStarts, true);
    updated = withNarration(
      source,
      pending.file,
      pending.duration,
      { cueStarts, file },
      narrationRecording(pending.file, pending.duration, pending.settings, pending.jobId),
    );
    await savePendingNarration(folder, { ...pending, publishedDigest: digest(updated) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Не удалось получить временные метки.";
    const message = `${pendingMessage} ${reason}`;
    await savePendingNarration(folder, { ...pending, message }).catch(() => undefined);
    throw new Error(message, { cause: error });
  }
  await publish(updated);
}

export function retryNarrationTiming(folder: string, signal?: AbortSignal) {
  return retrySavedTiming(folder, signal);
}

async function retrySavedTiming(folder: string, signal?: AbortSignal) {
  const { unlock } = requireNarrationLock(folder);
  try {
    const source = await readComposition(folder);
    const pending = await loadPendingNarration(folder, source);
    if (!pending) throw new Error("Нет записи, ожидающей синхронизации.");
    if (pending.sourceDigest !== digest(source))
      throw new Error(
        "Композиция изменилась после синтеза. Сохранённая запись доступна для прослушивания.",
      );
    await ensureNarrationInputs(folder, source, pending.textVersion);
    const bytes = await savedNarration(folder, pending.file);
    if (`assets/narration/${digest(bytes)}.wav` !== pending.file)
      throw new Error("Сохранённый WAV изменился после синтеза.");
    const settings = await speechProvider("gemini");
    await syncPendingNarration(folder, pending.draft?.source ?? source, pending, bytes, settings, {
      signal,
      publish: async (updated) => {
        await ensureNarrationInputs(folder, source, pending.textVersion);
        if (!pending.draft) {
          await publishCompositionAudio(folder, source, updated);
          return;
        }
        const index = {
          path: "index.html",
          before: Buffer.from(source).toString("base64"),
          after: Buffer.from(updated).toString("base64"),
        };
        const conflicts = await applyFiles(folder, [...pending.draft.changes, index], "apply");
        if (conflicts.length)
          throw new Error(`Проект изменился во время синхронизации: ${conflicts.join(", ")}.`);
      },
    });
    await clearPendingNarration(folder).catch(() => undefined);
  } finally {
    unlock();
  }
}
