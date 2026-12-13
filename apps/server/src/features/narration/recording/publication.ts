import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationCueEvents, withNarration } from "@bestgen/hyperframes/editing";
import { applyFiles, type TurnFile } from "../../agent-turns/turn-files";
import { copyProjectFile, projectPath, writeProjectFile } from "../../projects/project-files";
import { readBriefField } from "../../video-brief/brief.service";
import { NarrationTimingIssue } from "../timing/assembly";
import {
  clearPendingNarration,
  digest,
  loadPendingNarration,
  pendingMessage,
  savedNarrationPath,
  savePendingNarration,
  type PendingNarration,
} from "../persistence/pending";
import { requireNarrationLock } from "../persistence/variant";
import { readSpeechWords, recognizeSpeechWords, storeSpeechWords } from "../timing/word-cache";
import type { TimedWord } from "../providers/adapters";
import { speechProvider, type NarrationSelection } from "../providers/settings";
import { resolveSpeechCues, speechWords } from "../timing/cues";
import { narrationRecording } from "../providers/variant";
export type NarrationDraft = {
  variantFolder: string;
  originalSource: string;
  originalTextVersion: string;
  changes: TurnFile[];
  workspaceState?: boolean;
  onStagedAudio?: (file: string) => void;
};

export function readComposition(folder: string) {
  return readFile(join(folder, "index.html"), "utf8");
}

export async function publishCompositionAudio(folder: string, source: string, updated: string) {
  if (!(await writeProjectFile(folder, "index.html", updated, source, true)))
    throw new Error("Композиция изменилась во время подключения записи. Повторите операцию.");
}

export async function stageNarrationAudio(
  folder: string,
  source: string,
  extension: "mp3" | "wav",
) {
  const filename = `assets/narration/${await fileDigest(source)}.${extension}`;
  await stageAudioFile(folder, source, filename);
  return filename;
}

async function fileDigest(source: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  return hash.digest("hex");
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
  allowRecognition,
  words,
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
  allowRecognition: boolean;
  words: () => Promise<TimedWord[] | undefined>;
}) {
  const variant = draft?.variantFolder ?? folder;
  const filename = await stageNarrationAudio(variant, audio.path, "wav");
  draft?.onStagedAudio?.(filename);
  const pendingFolder = draft?.workspaceState ? folder : variant;
  const { duration } = audio;
  const cues = narrationCueEvents(source);
  const spokenCues = [...new Set(cues.map(({ phrase }) => phrase))].map(
    (phrase): [string, string] => [phrase, spokenCue?.(phrase) ?? phrase],
  );
  const verify = async () => {
    signal.throwIfAborted();
    await ensureFresh();
    await ensureNarrationInputs(folder, source, textVersion);
    signal.throwIfAborted();
  };
  if (draft) await stageAudioFile(folder, audio.path, filename);
  if (cues.length) {
    const pending: PendingNarration = {
      file: filename,
      duration,
      textVersion: draft?.workspaceState
        ? textVersion
        : (draft?.originalTextVersion ?? textVersion),
      sourceDigest: digest(draft?.workspaceState ? source : (draft?.originalSource ?? source)),
      message: pendingMessage,
      settings,
      jobId,
      cuePhrases: spokenCues,
      draft:
        draft && !draft.workspaceState
          ? {
              source,
              changes: draft.changes.filter(
                ({ path }) => path !== "index.html" && path !== filename,
              ),
            }
          : undefined,
    };
    await savePendingNarration(pendingFolder, pending);
    await syncPendingNarration(pendingFolder, source, pending, {
      audioFolder: variant,
      signal,
      allowRecognition,
      words,
      publish: async (updated) => {
        await verify();
        await publishCompositionAudio(folder, source, updated);
      },
      timingFolder: folder,
    });
  } else {
    await verify();
    await publishCompositionAudio(
      folder,
      source,
      withNarration(
        source,
        filename,
        duration,
        undefined,
        narrationRecording(filename, duration, settings, jobId),
      ),
    );
  }
  if (!draft || draft.workspaceState)
    await clearPendingNarration(pendingFolder).catch(() => undefined);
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
) {
  const timing = JSON.stringify(
    { duration, cues: [...starts].map(([phrase, start]) => ({ phrase, start })) },
    null,
    2,
  );
  const name = `${audio}.${digest(timing)}.timing.json`;
  if (!(await writeProjectFile(folder, name, timing, undefined, true)))
    throw new Error("Не удалось сохранить временные метки озвучки.");
  return name;
}

async function syncPendingNarration(
  folder: string,
  source: string,
  pending: PendingNarration,
  {
    signal,
    publish,
    allowRecognition,
    words,
    timingFolder = folder,
    audioFolder = folder,
  }: {
    signal?: AbortSignal;
    publish: (updated: string) => Promise<void>;
    allowRecognition: boolean;
    words?: () => Promise<TimedWord[] | undefined>;
    timingFolder?: string;
    audioFolder?: string;
  },
) {
  let updated: string;
  try {
    const cues = narrationCueEvents(source);
    const cueStarts = pending.cueStarts
      ? new Map(pending.cueStarts)
      : resolveSpeechCues(
          cues,
          await resolvePendingWords(audioFolder, pending, allowRecognition, words, signal),
          pending.duration,
          new Map(pending.cuePhrases),
        );
    pending = { ...pending, cueStarts: [...cueStarts] };
    const file = await writeTiming(timingFolder, pending.file, pending.duration, cueStarts);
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
    throw new NarrationTimingIssue(
      message,
      error instanceof NarrationTimingIssue && error.canRecognize,
    );
  }
  signal?.throwIfAborted();
  await publish(updated);
}

async function resolvePendingWords(
  folder: string,
  pending: PendingNarration,
  allowRecognition: boolean,
  words?: () => Promise<TimedWord[] | undefined>,
  signal?: AbortSignal,
) {
  const path = await savedNarrationPath(folder, pending.file);
  const cached = await readSpeechWords(path);
  if (cached) return cached;
  const settings = await speechProvider(pending.settings?.provider ?? "gemini", pending.settings);
  try {
    const assembled = await words?.();
    if (assembled) return await storeSpeechWords(path, assembled);
    if (allowRecognition && settings.token) {
      return await recognizeSpeechWords(path, (audio) =>
        speechWords(audio, fetch, settings, signal),
      );
    }
  } catch (error) {
    if (error instanceof NarrationTimingIssue) throw error;
    const reason = error instanceof Error ? error.message : "Не удалось получить метки слов.";
    throw new NarrationTimingIssue(reason, Boolean(settings.token));
  }
  if (!settings.token)
    throw new NarrationTimingIssue(
      `Укажите API-ключ ${settings.adapter.name} в настройках озвучки.`,
      false,
    );
  throw new NarrationTimingIssue(
    "Для синхронизации нужны метки слов. Распознавание записи может расходовать квоту.",
    true,
  );
}

export async function retryNarrationTiming(
  folder: string,
  signal?: AbortSignal,
  options?: {
    words: (pending: PendingNarration) => Promise<TimedWord[] | undefined>;
    verify: (pending: PendingNarration) => Promise<void>;
  },
) {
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
    await options?.verify(pending);
    const path = await savedNarrationPath(folder, pending.file);
    if (`assets/narration/${await fileDigest(path)}.wav` !== pending.file)
      throw new Error("Сохранённый WAV изменился после синтеза.");
    await syncPendingNarration(folder, pending.draft?.source ?? source, pending, {
      signal,
      words: options && (() => options.words(pending)),
      allowRecognition: true,
      publish: async (updated) => {
        await ensureNarrationInputs(folder, source, pending.textVersion);
        signal?.throwIfAborted();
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
