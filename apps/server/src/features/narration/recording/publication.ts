import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationLevels } from "../audio/wave";
import { reconcileSceneTransitions } from "../../compositions/motion/source";
import {
  hasLessonPlayer,
  narrationCueEvents,
  withMascotLevels,
  withLessonWords,
  withNarration as retimeNarration,
} from "@bestgen/hyperframes/editing";
import type { TurnIdentity } from "../../agent-turns/edits/turn-receipt";
import {
  fileContents,
  withProjectFileMutation,
  type ProjectFileChange,
} from "../../projects/file-transaction";
import { copyProjectFile, projectPath, writeProjectFile } from "../../projects/project-files";
import { readBriefField } from "../../video-brief/brief.service";
import { NarrationTimingIssue } from "../timing/assembly";
import {
  clearPendingNarration,
  loadPendingNarration,
  pendingMessage,
  savedNarrationPath,
  savePendingNarration,
  type PendingNarration,
} from "../persistence/pending";
import { digest, fileDigest } from "../../../infrastructure/digests";
import { requireNarrationLock } from "../persistence/variant";
import { readSpeechWords, recognizeSpeechWords, storeSpeechWords } from "../timing/word-cache";
import type { TimedWord } from "../providers/adapters/contract";
import { speechProvider, type NarrationSelection } from "../providers/settings/studio";
import { resolveSpeechCues, speechWords } from "../timing/cues";
import { narrationRecording } from "../providers/settings/variant";
export type NarrationDraft = {
  variantFolder: string;
  originalSource: string;
  originalTextVersion: string;
  changes: ProjectFileChange[];
  preconditions?: ProjectFileChange[];
  turn?: TurnIdentity;
  workspaceState?: boolean;
  onStagedAudio?: (file: string) => void;
};

export function readComposition(folder: string) {
  return readFile(join(folder, "index.html"), "utf8");
}

export async function publishCompositionAudio(
  folder: string,
  source: string,
  updated: string,
  beforePublish?: () => Promise<void>,
) {
  return withProjectFileMutation(folder, async () => {
    await beforePublish?.();
    if (!(await writeProjectFile(folder, "index.html", updated, source, true)))
      throw new Error("Композиция изменилась во время подключения записи. Повторите операцию.");
  });
}

export const narrationAudioPath = /^assets\/narration\/([a-f0-9]{64})\.(mp3|wav)$/;

export async function retainNarrationClip(workspace: string, variant: string, file: string) {
  const match = narrationAudioPath.exec(file);
  const source = await savedNarrationPath(workspace, file);
  if (!match || match[1] !== (await fileDigest(source)))
    throw new Error("Сохранённая запись изменилась в рабочей папке.");
  await stageAudioFile(variant, source, file);
}

export async function stageNarrationAudio(
  folder: string,
  source: string,
  extension: "mp3" | "wav",
  workspace = folder,
) {
  const filename = `assets/narration/${await fileDigest(source)}.${extension}`;
  await stageAudioFile(folder, source, filename);
  if (workspace !== folder) await stageAudioFile(workspace, source, filename);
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
  allowRecognition,
  words,
  captions,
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
  captions?: () => Promise<TimedWord[] | undefined>;
}) {
  const variant = draft?.variantFolder ?? folder;
  const filename = await stageNarrationAudio(variant, audio.path, "wav", folder);
  draft?.onStagedAudio?.(filename);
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
  if (cues.length) {
    const pending: PendingNarration = {
      file: filename,
      duration,
      textVersion: draft?.originalTextVersion ?? textVersion,
      sourceDigest: digest(draft?.originalSource ?? source),
      message: pendingMessage,
      settings,
      jobId,
      cuePhrases: spokenCues,
      draft: draft
        ? {
            source,
            turn: draft.turn,
            preconditions: draft.preconditions,
            changes: draft.changes.filter(({ path }) => path !== "index.html" && path !== filename),
          }
        : undefined,
    };
    await savePendingNarration(variant, pending);
    await syncPendingNarration(variant, source, pending, {
      audioFolder: variant,
      signal,
      allowRecognition,
      words,
      publish: (updated, timing) =>
        publishCompositionAudio(folder, source, updated, async () => {
          await verify();
          await stageTiming(folder, timing);
          signal.throwIfAborted();
        }),
      timingFolder: folder,
    });
  } else {
    await publishCompositionAudio(
      folder,
      source,
      await withNarration(
        folder,
        source,
        filename,
        duration,
        hasLessonPlayer(source) ? { words: await captions?.() } : undefined,
        narrationRecording(filename, duration, settings, jobId),
      ),
      verify,
    );
  }
  if (!draft) await clearPendingNarration(variant).catch(() => undefined);
  return filename;
}

async function ensureNarrationInputs(folder: string, source: string, version: string) {
  if ((await readBriefField(folder, "narration")).version !== version)
    throw new Error("Текст диктора изменился во время озвучки.");
  if ((await readComposition(folder)) !== source)
    throw new Error("Композиция изменилась во время озвучки.");
}

function narrationTiming(audio: string, duration: number, starts: ReadonlyMap<string, number>) {
  const timing = JSON.stringify(
    { duration, cues: [...starts].map(([phrase, start]) => ({ phrase, start })) },
    null,
    2,
  );
  const path = `${audio}.${digest(timing)}.timing.json`;
  return { path, timing };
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
    saveTiming = true,
  }: {
    signal?: AbortSignal;
    publish: (updated: string, timing: ProjectFileChange) => Promise<void>;
    allowRecognition: boolean;
    words?: () => Promise<TimedWord[] | undefined>;
    timingFolder?: string;
    audioFolder?: string;
    saveTiming?: boolean;
  },
) {
  let updated: string;
  let timingChange: ProjectFileChange;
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
    const { path: file, timing } = narrationTiming(pending.file, pending.duration, cueStarts);
    const before = await fileContents(timingFolder, file);
    const after = Buffer.from(timing).toString("base64");
    if (before !== null && before !== after) throw new Error("Файл временных меток изменился.");
    timingChange = { path: file, before, after };
    updated = retimeNarration(
      source,
      pending.file,
      pending.duration,
      {
        cueStarts,
        file,
        words: hasLessonPlayer(source)
          ? await readSpeechWords(await savedNarrationPath(audioFolder, pending.file))
          : undefined,
      },
      narrationRecording(pending.file, pending.duration, pending.settings, pending.jobId),
    );
    updated = reconcileSceneTransitions(source, updated);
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
  try {
    updated = await syncMascotAudio(audioFolder, updated);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Не удалось обработать звук урока.";
    const message = pendingMessage + " " + reason;
    await savePendingNarration(folder, { ...pending, message });
    throw new NarrationTimingIssue(message, false);
  }
  if (saveTiming)
    await savePendingNarration(folder, { ...pending, publishedDigest: digest(updated) });
  signal?.throwIfAborted();
  await publish(updated, timingChange);
}

async function stageTiming(folder: string, { path, after }: ProjectFileChange) {
  if (!(await writeProjectFile(folder, path, Buffer.from(after!, "base64"), undefined, true)))
    throw new Error("Не удалось сохранить временные метки озвучки.");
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
  try {
    const assembled = await words?.();
    if (assembled) return await storeSpeechWords(path, assembled);
    if (!pending.jobId) {
      const settings = await speechProvider(
        pending.settings?.provider ?? "gemini",
        pending.settings,
      );
      if (!settings.token)
        throw new NarrationTimingIssue(
          `Укажите API-ключ ${settings.adapter.name} в настройках озвучки.`,
          false,
        );
      if (allowRecognition)
        return await recognizeSpeechWords(path, (audio) =>
          speechWords(audio, fetch, settings, signal),
        );
    }
  } catch (error) {
    if (error instanceof NarrationTimingIssue) throw error;
    const reason = error instanceof Error ? error.message : "Не удалось получить метки слов.";
    throw new NarrationTimingIssue(reason, true);
  }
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
    published?: (pending: PendingNarration) => Promise<void>;
    publishDraft?: (
      draft: NonNullable<PendingNarration["draft"]>,
      entries: ProjectFileChange[],
    ) => Promise<void>;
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
    if (pending.draft) {
      for (const { path, before } of [
        ...pending.draft.changes,
        ...(pending.draft.preconditions ?? []),
      ]) {
        if ((await fileContents(folder, path)) !== before)
          throw new Error(`Проект изменился после синтеза: ${path}.`);
      }
    }
    await options?.verify(pending);
    const path = await savedNarrationPath(folder, pending.file);
    if (`assets/narration/${await fileDigest(path)}.wav` !== pending.file)
      throw new Error("Сохранённый WAV изменился после синтеза.");
    await syncPendingNarration(folder, pending.draft?.source ?? source, pending, {
      signal,
      words: options && (() => options.words(pending)),
      allowRecognition: true,
      saveTiming: !pending.draft,
      publish: async (updated, timing) => {
        if (!pending.draft) {
          await publishCompositionAudio(folder, source, updated, async () => {
            await ensureNarrationInputs(folder, source, pending.textVersion);
            await options?.verify(pending);
            signal?.throwIfAborted();
            await stageTiming(folder, timing);
            signal?.throwIfAborted();
          });
          return;
        }
        await ensureNarrationInputs(folder, source, pending.textVersion);
        signal?.throwIfAborted();
        const index = {
          path: "index.html",
          before: Buffer.from(source).toString("base64"),
          after: Buffer.from(updated).toString("base64"),
        };
        if (!options?.publishDraft)
          throw new Error("Не удалось подготовить публикацию правки агента.");
        const entries = [
          ...pending.draft.changes.filter(({ path }) => path !== timing.path),
          index,
        ];
        if (timing.before !== timing.after) entries.push(timing);
        await options.publishDraft(pending.draft, entries);
      },
    });
    await options?.published?.(pending);
    if (!pending.draft) await clearPendingNarration(folder).catch(() => undefined);
  } finally {
    unlock();
  }
}

export async function withNarration(
  folder: string,
  source: string,
  media: string,
  duration: number,
  timing: Parameters<typeof retimeNarration>[3],
  recording: string,
) {
  const updated = retimeNarration(source, media, duration, timing, recording);
  return syncMascotAudio(folder, reconcileSceneTransitions(source, updated));
}

export function syncMascotAudio(
  folder: string,
  html: string,
  captions = new Map<string, TimedWord[]>(),
) {
  return withMascotLevels(withLessonWords(html, captions), async (file) => {
    if (!narrationAudioPath.test(file)) return;
    const path = await savedNarrationPath(folder, file);
    return narrationLevels(path);
  });
}
