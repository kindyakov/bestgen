import { basename } from "node:path";
import { readBriefField } from "../../video-brief/brief.service";
import { geminiDialogue } from "../providers/adapters/gemini";
import { NarrationTimingIssue } from "../timing/assembly";
import {
  assembleNarrationFragments,
  inspectNarrationFragments,
  runNarrationFragments,
} from "../fragments/synthesis";
import { NarrationFragmentError } from "../providers/request-error";
import { pronunciationResolver } from "../fragments/plan";
import { narrationScript, spokenNarrationText } from "../fragments/script";
import { publishNarration, readComposition, type NarrationDraft } from "../recording/publication";
import { speechProvider } from "../providers/settings/studio";
import { ensureSynthesisAvailable, synthesizeSpeech } from "../providers/synthesis";
import { audioPath, type StoredJob } from "../persistence/job-record";
import type { NarrationLock } from "../persistence/variant";
import type { JobDecision } from "./contract";
import { type ActiveNarrationJob, withActiveJob } from "./active";
import { StaleNarration, verifyAgainstSnapshot } from "./input";
import { fragmentOptions, saveJob, findAssembledAudio } from "../persistence/jobs";
import { jobView } from "./view";
import { jobSpeechWords } from "../recording/job-timing";

export const interruptedMessage = "Озвучка прервана. Готовые фрагменты сохранены.";

export async function generateJobAudio(
  variant: string,
  active: ActiveNarrationJob,
  {
    allowUncertain = false,
    sourceOnly = false,
    fetcher = fetch,
    allowPauseRecognition = false,
  }: {
    allowUncertain?: boolean;
    sourceOnly?: boolean;
    fetcher?: typeof fetch;
    allowPauseRecognition?: boolean;
  } = {},
) {
  const { job, signal } = active;
  const options = fragmentOptions(variant, job);
  const settings =
    job.localOnly && !allowPauseRecognition
      ? undefined
      : await speechProvider(job.selection.provider, job.selection);
  const progress = await inspectNarrationFragments(options);
  if (settings && !job.localOnly && progress.ready < progress.total)
    ensureSynthesisAvailable(settings);
  job.status = job.localOnly ? "assembling" : "synthesizing";
  job.message = undefined;
  await saveJob(variant, job);
  const assembly = {
    ...options,
    signal,
    requestedDuration: job.requestedDuration,
    speed: job.speed,
    approvedSpeed: job.approvedSpeed,
    recognize:
      allowPauseRecognition && settings?.token
        ? (audio: Uint8Array<ArrayBuffer>, extension: "mp3" | "wav") =>
            settings.adapter.transcribe({
              token: settings.token!,
              audio,
              extension,
              fetcher,
              signal,
            })
        : undefined,
    sourceOnly,
  };
  if (job.localOnly) return assembleNarrationFragments(assembly);
  return runNarrationFragments({
    ...assembly,
    allowUnknownRetry: allowUncertain,
    synthesize: ({ synthesisText, dialogue }, requestSignal) =>
      dialogue
        ? geminiDialogue(dialogue, job.selection.model, {
            token: ensureSynthesisAvailable(settings!),
            fetcher,
            signal: requestSignal,
          })
        : synthesizeSpeech(synthesisText, fetcher, settings!, requestSignal, job.plan),
    onProgress: (progress) => {
      active.progress = progress;
      if (progress.stage) job.status = progress.stage;
    },
  });
}

export async function recordJobFailure(
  variant: string,
  active: ActiveNarrationJob,
  error: unknown,
) {
  const { job, signal } = active;
  job.status =
    error instanceof StaleNarration
      ? "stale"
      : signal.aborted
        ? "cancelled"
        : error instanceof NarrationFragmentError && error.kind === "unknown"
          ? "uncertain"
          : "failed";
  job.message = signal.aborted
    ? interruptedMessage
    : error instanceof Error
      ? error.message
      : "Не удалось завершить озвучку.";
  if (error instanceof NarrationTimingIssue)
    job.timingIssue = { message: error.message, canRecognize: error.canRecognize };
  await saveJob(variant, job).catch(() => undefined);
}

export function runJob(
  folder: string,
  job: StoredJob,
  options: {
    signal?: AbortSignal;
    draft?: NarrationDraft;
    apply?: boolean;
    decision?: JobDecision;
  } = {},
) {
  return withActiveJob(job, options.signal, (active) => executeJob(folder, active, options));
}

async function executeJob(
  folder: string,
  active: ActiveNarrationJob,
  {
    draft,
    apply = false,
    decision = {},
  }: { draft?: NarrationDraft; apply?: boolean; decision?: JobDecision },
) {
  const { job, signal } = active;
  const variant = draft?.variantFolder ?? folder;
  const ensureFresh = apply
    ? async () => {}
    : verifyAgainstSnapshot(variant, job, folder, draft?.workspaceState ? folder : variant);
  try {
    job.timingIssue = undefined;
    let audio: { path: string; duration: number } | undefined = await findAssembledAudio(
      variant,
      job,
    );
    if (!audio) {
      const assembled = apply
        ? await assembleNarrationFragments({
            ...fragmentOptions(variant, job),
            requestedDuration: job.requestedDuration,
            speed: job.speed,
            approvedSpeed: job.approvedSpeed,
            signal,
          })
        : await generateJobAudio(variant, active, decision);
      audio = assembled;
      job.fit = assembled.fit;
      job.pauseIssue = assembled.pauseIssue;
      const intervals: NonNullable<NonNullable<StoredJob["assembled"]>["intervals"]> = {};
      for (const { sourceIndex, outputStart, outputEnd } of assembled.timing ?? []) {
        const index = String(sourceIndex);
        const interval = intervals[index];
        if (interval) interval.end = outputEnd;
        else intervals[index] = { start: outputStart, end: outputEnd };
      }
      job.assembled = {
        file: audioPath.parse(basename(audio.path)),
        duration: audio.duration,
        intervals,
        timing: assembled.timing,
      };
      for (const [index, fragment] of job.plan.fragments.entries())
        fragment.selectedTake = assembled.takes[index];
    }
    signal.throwIfAborted();
    if (job.pauseIssue || (job.fit && !apply)) {
      const message =
        job.pauseIssue?.message ??
        `Для точной подгонки нужна скорость ${job.fit!.requiredSpeed.toFixed(3)}×. Ускоренная речь может потерять разборчивость. Подтвердите эту скорость, увеличьте длительность, отредактируйте текст или попросите агента сократить его. Полная запись сохранена.`;
      throw new NarrationFragmentError("local", message);
    }
    if (job.kind === "clip") {
      job.status = "completed";
      job.message = undefined;
      await saveJob(variant, job);
      return;
    }
    job.status = "publishing";
    await saveJob(variant, job);
    const publishInputs = await readBriefField(folder, "narration");
    const source = await readComposition(folder);
    await ensureFresh();
    signal.throwIfAborted();
    const pronounce = pronunciationResolver(
      job.plan.fragments.flatMap(({ pronunciation }) => pronunciation),
    );
    job.publishedFile = await publishNarration({
      folder,
      source,
      textVersion: publishInputs.version,
      spokenCue: (cue) => spokenNarrationText(pronounce(narrationScript(cue).text).synthesisText),
      audio,
      settings: job.selection,
      draft,
      jobId: job.id,
      signal,
      ensureFresh,
      allowRecognition: Boolean(decision.allowTimingRecognition),
      words: () => jobSpeechWords(variant, job, Boolean(decision.allowTimingRecognition), signal),
    });
    job.status = draft ? "stale" : "completed";
    job.fit = undefined;
    job.message = undefined;
    await saveJob(variant, job);
    return draft ? job.publishedFile : undefined;
  } catch (error) {
    await recordJobFailure(variant, active, error);
    throw error;
  }
}

export function launchJob(
  folder: string,
  job: StoredJob,
  lock: NarrationLock,
  decision: JobDecision = {},
) {
  void runJob(folder, job, { decision })
    .catch(() => undefined)
    .finally(() => lock.unlock());
  return jobView(job);
}
