import { randomUUID } from "node:crypto";
import { lstat, readFile, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { narrationTrack } from "@bestgen/hyperframes/editing";
import { z } from "@hono/zod-openapi";
import { copyProjectFile, projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import { geminiDialogue } from "./gemini-speech";
import { assemblyTiming, NarrationTimingIssue, timingForTakes } from "./narration-assembly-timing";
import { narrationDialogueSnapshot } from "./narration-dialogue-plan";
import {
  assembleNarrationFragments,
  inspectNarrationFragments,
  NarrationFragmentError,
  planNarrationFragments,
  runNarrationFragments,
  type NarrationFragmentPlan,
  type NarrationFragmentProgress,
  type NarrationPronunciation,
} from "./narration-fragments";
import { pronunciationResolver } from "./narration-fragment-plan";
import {
  copyReadyNarrationTakes,
  inspectFragment,
  type FragmentTakeAudio,
} from "./narration-fragment-store";
import { narrationScript, spokenNarrationText } from "./narration-script";
import { digest, type PendingNarration } from "./narration-pending";
import {
  publishNarration,
  readComposition,
  retryNarrationTiming as retrySavedTiming,
  stageNarrationAudio,
  type NarrationDraft,
} from "./narration-publication";
import {
  narrationId,
  narrationPronunciation,
  narrationState,
  readNarrationVariantId,
  registeredNarrationRoots,
  requireNarrationLock,
  trackNarrationStorage,
  tryNarrationLock,
} from "./narration-storage";
import {
  copyNarrationSelections,
  narrationFragmentId,
  narrationTakeReference,
  requireFragment,
  requireTake,
  selectNarrationTake,
  takeCatalogue,
  takeView,
  withSelectedTakes,
  type narrationTakeInput,
} from "./narration-takes";
import { narrationSelection, speechModelFor, speechProvider } from "./speech-provider";
import {
  ensureSynthesisAvailable,
  synthesisInstructions,
  synthesizeSpeech,
} from "./speech-synthesis";
import { effectiveSpeechSelection, variantSpeechProvider } from "./variant-narration";

const jobStatus = z.enum([
  "queued",
  "synthesizing",
  "assembling",
  "publishing",
  "completed",
  "stale",
  "cancelled",
  "failed",
  "uncertain",
]);
const duration = z.number().finite().positive().max(7200);
const speed = z.number().finite().min(0.75).max(1.5);
const approvedSpeed = z.number().finite().positive();
const fit = z.object({
  requiredSpeed: approvedSpeed,
  limit: approvedSpeed,
  targetDuration: duration,
});
const pauseIssue = z.object({ message: z.string(), canRecognize: z.boolean() });
const assemblyDecision = z.object({
  allowPauseRecognition: z.boolean().optional(),
  allowTimingRecognition: z.boolean().optional(),
  approvedSpeed: approvedSpeed.optional(),
});
const audioPath = z.string().regex(/^[\w.-]+\.wav$/i);
const storedJob = z.object({
  id: narrationId,
  kind: z.literal("clip").optional(),
  fragment: narrationFragmentId.optional(),
  localOnly: z.boolean().optional(),
  variantId: narrationId,
  status: jobStatus,
  createdAt: z.iso.datetime(),
  selection: narrationSelection,
  plan: narrationSelection.extend({
    hash: z.hash("sha256"),
    instructionField: z.enum(["instructions", "speech_metadata.style"]).optional(),
    fragments: z.array(
      z.object({
        id: z.hash("sha256"),
        takeKey: z.hash("sha256"),
        selectedTake: narrationTakeReference.optional(),
        text: z.string(),
        synthesisText: z.string(),
        dialogue: narrationDialogueSnapshot.optional(),
        planningText: z.string().optional(),
        spokenText: z.string().optional(),
        pauses: z
          .array(
            z.object({
              duration,
              afterWords: z.number().int(),
              at: z.enum(["start", "end"]).optional(),
            }),
          )
          .optional(),
        pronunciation: z.array(z.object({ word: z.string(), pronunciation: z.string() })),
      }),
    ),
  }),
  requestedDuration: duration.optional(),
  speed: speed.optional(),
  approvedSpeed: approvedSpeed.optional(),
  fit: fit.optional(),
  pauseIssue: pauseIssue.optional(),
  timingIssue: pauseIssue.optional(),
  sourceDigest: z.string(),
  textVersion: z.string(),
  message: z.string().optional(),
  assembled: z
    .object({
      file: audioPath,
      duration: z.number().positive(),
      timing: z.array(assemblyTiming).optional(),
      intervals: z
        .record(
          z.string(),
          z.object({
            start: z.number().nonnegative(),
            end: z.number().nonnegative(),
          }),
        )
        .optional(),
    })
    .optional(),
  publishedFile: z
    .string()
    .regex(/^assets\/narration\/[a-f0-9]{64}\.wav$/)
    .optional(),
});
type StoredJob = z.infer<typeof storedJob>;
type Lock = ReturnType<typeof requireNarrationLock>;
type ActiveJob = {
  job: StoredJob;
  controller: AbortController;
  signal: AbortSignal;
  progress?: NarrationFragmentProgress;
};
const activeJobs = new Map<string, ActiveJob>();
const startingJobs = new Map<string, Promise<NarrationJob>>();
const inProgress = new Set<StoredJob["status"]>([
  "queued",
  "synthesizing",
  "assembling",
  "publishing",
]);
const staleMessage =
  "Текст, настройки озвучки или композиция изменились. Запись сохранена отдельно.";
const interruptedMessage = "Озвучка прервана. Готовые фрагменты сохранены.";
const uncertainMessage =
  "Провайдер мог принять запрос. Подтвердите возможное повторное списание, чтобы продолжить.";
class StaleNarration extends Error {
  constructor() {
    super(staleMessage);
  }
}

export const narrationJobDecision = assemblyDecision.extend({
  allowUncertain: z.boolean().optional(),
});
export const narrationJobInput = assemblyDecision
  .extend({
    duration: duration.optional(),
    speed: speed.optional(),
    force: z.boolean().optional(),
    fingerprint: z.string().optional(),
  })
  .openapi("NarrationJobInput");
export const narrationPlanOutput = z
  .object({
    characters: z.number().int().nonnegative(),
    totalFragments: z.number().int().nonnegative(),
    readyFragments: z.number().int().nonnegative(),
    newFragments: z.number().int().nonnegative(),
    fingerprint: z.string(),
  })
  .openapi("NarrationPlan");
export const narrationJobOutput = z
  .object({
    id: narrationId,
    kind: z.literal("clip").optional(),
    fragment: narrationFragmentId.optional(),
    status: jobStatus,
    createdAt: z.string(),
    totalFragments: z.number().int().nonnegative(),
    readyFragments: z.number().int().nonnegative(),
    duration: z.number().nonnegative(),
    hasAudio: z.boolean(),
    message: z.string().optional(),
    speed: speed.optional(),
    targetDuration: duration.optional(),
    fit: fit.optional(),
    pauseIssue: pauseIssue.optional(),
    timingIssue: pauseIssue.optional(),
    cancelling: z.boolean().optional(),
  })
  .openapi("NarrationJob");
export const narrationJobsOutput = z
  .object({
    jobs: z.array(narrationJobOutput),
    active: narrationId.optional(),
  })
  .openapi("NarrationJobs");
type NarrationJob = z.infer<typeof narrationJobOutput>;
type JobInput = z.infer<typeof narrationJobInput>;

function jobLocation(folder: string, id: string) {
  narrationId.parse(id);
  return projectPath(folder, `.bestgen-narration/jobs/${id}`);
}

function fragmentOptions(
  folder: string,
  { id, variantId, plan }: Pick<StoredJob, "id" | "variantId" | "plan">,
) {
  return {
    jobDirectory: jobLocation(folder, id),
    takesDirectory: narrationState(folder)!.takesDirectory,
    variantId,
    plan,
  };
}

async function loadJob(folder: string, id: string): Promise<StoredJob | undefined> {
  const directory = jobLocation(folder, id);
  const info = await lstat(directory, { throwIfNoEntry: false });
  if (!info?.isDirectory()) return;
  const manifest = join(directory, "job.json");
  if (!(await lstat(manifest, { throwIfNoEntry: false }))?.isFile()) return;
  const job = storedJob.parse(JSON.parse(await readFile(manifest, "utf8")));
  if (job.id !== id) throw new Error("Идентификатор записи озвучки не совпадает.");
  return job;
}

async function saveJob(folder: string, job: StoredJob) {
  if (
    !(await writeProjectFile(
      folder,
      `.bestgen-narration/jobs/${job.id}/job.json`,
      JSON.stringify(job),
      undefined,
      true,
    ))
  )
    throw new Error("Не удалось сохранить состояние озвучки.");
}

async function savedJobs(folder: string) {
  const dir = narrationState(folder, false)?.jobsDirectory;
  if (!dir || !(await lstat(dir, { throwIfNoEntry: false }))?.isDirectory()) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const jobs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && narrationId.safeParse(entry.name).success)
      .map(({ name }) => loadJob(folder, name)),
  );
  return jobs
    .filter((job) => job !== undefined)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

async function readInputs(
  folder: string,
  variantFolder: string,
  input: JobInput,
  id: string,
  allowEmpty = false,
  settingsFolder = variantFolder,
) {
  const { text, version } = await readBriefField(folder, "narration");
  if (!text.trim() && !allowEmpty) throw new Error("Сначала сохраните текст диктора.");
  const [settings, source, pronunciation, jobs] = await Promise.all([
    variantSpeechProvider(settingsFolder),
    readComposition(folder),
    narrationPronunciation(settingsFolder),
    savedJobs(variantFolder),
  ]);
  const current = compositionJob(source);
  const published = jobs.find((job) => job.id === current && job.kind !== "clip");
  const previous = published?.plan ?? jobs.find((job) => job.kind !== "clip")?.plan;
  const selection = effectiveSpeechSelection(settings);
  const planned = text.trim()
    ? planNarrationFragments({
        ...selection,
        ...synthesisInstructions(settings),
        audioTags: speechModelFor(settings)?.capabilities.audioTags,
        text,
        pronunciation,
        previous,
        forceNew: input.force ? id : undefined,
      })
    : { ...selection, hash: digest(""), fragments: [] };
  const plan = input.force
    ? planned
    : await withSelectedTakes(settingsFolder, planned, published?.plan);
  return { settings, selection, source, text, version, plan, previous, published, pronunciation };
}

function fingerprint(plan: NarrationFragmentPlan, { duration, speed, force }: JobInput) {
  const choices = force ? [] : plan.fragments.map(({ selectedTake }) => selectedTake?.id);
  return digest(JSON.stringify([plan.hash, duration, speed, Boolean(force), choices]));
}

export async function planNarrationJob(folder: string, input: JobInput, variant = folder) {
  const id = randomUUID();
  const { text, plan } = await readInputs(folder, variant, input, id, false, folder);
  const variantId = readNarrationVariantId(variant);
  const progress =
    variantId &&
    (await inspectNarrationFragments(fragmentOptions(variant, { id, variantId, plan })));
  const readyFragments = (progress && progress.ready) || 0;
  return {
    characters: [...text].length,
    totalFragments: plan.fragments.length,
    readyFragments,
    newFragments: plan.fragments.length - readyFragments,
    fingerprint: fingerprint(plan, input),
  };
}

function jobView(job: StoredJob, progress?: NarrationFragmentProgress): NarrationJob {
  const totalFragments = job.plan.fragments.length;
  return {
    id: job.id,
    kind: job.kind,
    fragment: job.fragment,
    status: job.status,
    createdAt: job.createdAt,
    totalFragments,
    readyFragments: progress?.ready ?? (job.assembled ? totalFragments : 0),
    duration: job.assembled?.duration ?? progress?.duration ?? 0,
    hasAudio: Boolean(job.assembled || progress?.ready),
    message: job.message,
    speed: job.speed,
    targetDuration: job.requestedDuration,
    fit: job.fit,
    pauseIssue: job.pauseIssue,
    timingIssue: job.timingIssue,
  };
}

function compositionJob(source: string) {
  const recording = narrationTrack(source)?.recording;
  if (recording) {
    try {
      return storedJob.shape.id.optional().parse(JSON.parse(recording).jobId);
    } catch {
      // Older compositions and authored recording attributes can use another format.
    }
  }
}

export async function publishedNarrationParts(folder: string, source: string) {
  const id = compositionJob(source);
  const job = id && (await loadJob(folder, id));
  if (!job) return;
  return job.plan.fragments.map((fragment) => ({
    text: fragment.spokenText ?? spokenNarrationText(fragment.synthesisText),
    fragmentId: fragment.id,
  }));
}

async function jobSpeechWords(
  folder: string,
  job: StoredJob,
  recognize: boolean,
  signal?: AbortSignal,
) {
  if (!job.assembled?.timing?.length) return;
  const options = fragmentOptions(folder, job);
  const takes: FragmentTakeAudio[] = [];
  for (const fragment of job.plan.fragments) {
    if (!fragment.selectedTake) return;
    const { source } = await inspectFragment(options, fragment, false);
    if (!source) return;
    takes.push(source);
  }
  const settings = recognize
    ? await speechProvider(job.selection.provider, job.selection)
    : undefined;
  return timingForTakes(takes, job.assembled.timing, settings, signal);
}

export async function publishedNarrationWords(
  folder: string,
  source: string,
  recognize: boolean,
  signal?: AbortSignal,
  pending?: PendingNarration | null,
) {
  const id = pending?.jobId ?? compositionJob(source);
  const job = id && (await loadJob(folder, id));
  if (job) return jobSpeechWords(folder, job, recognize, signal);
}

export function retryNarrationTiming(folder: string, signal?: AbortSignal) {
  return retrySavedTiming(folder, signal, {
    words: (pending) => publishedNarrationWords(folder, "", true, signal, pending),
    verify: async (pending) => {
      const job = pending.jobId && (await loadJob(folder, pending.jobId));
      if (job && job.localOnly) await verifyAgainstSnapshot(folder, job)();
    },
  });
}

async function jobViewOnDisk(
  folder: string,
  job: StoredJob,
  current: string | undefined,
  locked: boolean,
) {
  const running = activeJobs.get(job.variantId);
  if (running?.job.id === job.id) {
    const activeStatus = inProgress.has(running.job.status) ? running.job.status : "publishing";
    return {
      ...jobView({ ...running.job, status: activeStatus }, running.progress),
      cancelling: running.signal.aborted,
    };
  }
  if (job.id === current)
    return jobView({ ...job, status: "completed", message: undefined, timingIssue: undefined });
  if (job.assembled && !inProgress.has(job.status)) return jobView(job);
  const progress = await inspectNarrationFragments(fragmentOptions(folder, job));
  if (progress.unknown && (locked || !inProgress.has(job.status)))
    return jobView({ ...job, status: "uncertain", message: uncertainMessage }, progress);
  if (locked && inProgress.has(job.status)) {
    return jobView({ ...job, status: "cancelled", message: interruptedMessage }, progress);
  }
  return jobView(job, progress);
}

export async function listNarrationJobs(folder: string) {
  let jobs = await savedJobs(folder);
  if (!jobs.length) return { jobs: [] };
  const lock = jobs.some((job) => inProgress.has(job.status))
    ? tryNarrationLock(folder)
    : undefined;
  try {
    if (lock) jobs = await savedJobs(folder);
    const current = compositionJob(await readComposition(folder));
    const views = await Promise.all(
      jobs.map((job) => jobViewOnDisk(folder, job, current, Boolean(lock))),
    );
    return { jobs: views, active: views.find((job) => inProgress.has(job.status))?.id };
  } finally {
    lock?.unlock();
  }
}

async function prepareJob(
  folder: string,
  input: JobInput,
  lock: Lock,
  draft?: NarrationDraft,
  localOnly = false,
) {
  const variant = draft?.variantFolder ?? folder;
  const id = randomUUID();
  const inputs = await readInputs(
    folder,
    variant,
    input,
    id,
    false,
    draft?.workspaceState ? folder : variant,
  );
  if (input.fingerprint && fingerprint(inputs.plan, input) !== input.fingerprint)
    throw new Error("Параметры озвучки изменились. Обновите оценку перед запуском.");
  const job: StoredJob = {
    id,
    variantId: lock.variantId,
    ...(localOnly && { localOnly }),
    status: "queued",
    createdAt: new Date().toISOString(),
    selection: inputs.selection,
    plan: inputs.plan,
    requestedDuration: input.duration,
    speed: input.speed,
    approvedSpeed: input.approvedSpeed,
    sourceDigest: digest(draft?.originalSource ?? inputs.source),
    textVersion: draft?.originalTextVersion ?? inputs.version,
  };
  const progress = await inspectNarrationFragments(fragmentOptions(variant, job));
  if (progress.ready < progress.total) {
    if (localOnly) throw new Error("Сначала завершите синтез всех фрагментов озвучки.");
    ensureSynthesisAvailable(inputs.settings);
  }
  trackNarrationStorage(lock);
  await saveJob(variant, job);
  return job;
}

function verifyAgainstSnapshot(
  folder: string,
  job: StoredJob,
  snapshotFolder = folder,
  settingsFolder = folder,
) {
  return async () => {
    const { text, version } = await readBriefField(folder, "narration");
    const source = await readComposition(folder);
    if (version !== job.textVersion || digest(source) !== job.sourceDigest)
      throw new StaleNarration();
    const [pronunciation, current] = await Promise.all([
      narrationPronunciation(settingsFolder),
      variantSpeechProvider(settingsFolder),
    ]);
    const snapshotText =
      snapshotFolder === folder ? text : (await readBriefField(snapshotFolder, "narration")).text;
    const selection = effectiveSpeechSelection(current);
    const speech = synthesisInstructions(current);
    if (
      selection.provider === job.selection.provider &&
      selection.model === job.selection.model &&
      selection.voice === job.selection.voice &&
      current.instructions === job.selection.instructions &&
      !speech.instructionField
    ) {
      speech.instructions = job.plan.instructions;
      speech.instructionField = job.plan.instructionField;
    }
    const plan = planNarrationFragments({
      ...selection,
      ...speech,
      audioTags: speechModelFor(current)?.capabilities.audioTags,
      text: snapshotText,
      pronunciation,
      previous: job.plan,
    });
    if (plan.hash !== job.plan.hash) throw new StaleNarration();
    if (job.localOnly && job.assembled) {
      const currentId = compositionJob(source);
      const published = currentId ? await loadJob(folder, currentId) : undefined;
      const selected = await withSelectedTakes(settingsFolder, plan, published?.plan);
      const options = fragmentOptions(folder, job);
      for (const [index, fragment] of selected.fragments.entries()) {
        const { source: take } = await inspectFragment(options, fragment, false);
        if (take?.take.id !== job.plan.fragments[index]?.selectedTake?.id)
          throw new StaleNarration();
      }
    }
  };
}

async function generateJobAudio(
  variant: string,
  active: ActiveJob,
  allowUncertain: boolean,
  sourceOnly = false,
  fetcher: typeof fetch = fetch,
  allowPauseRecognition = false,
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

async function recordJobFailure(variant: string, active: ActiveJob, error: unknown) {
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

async function runJob(
  folder: string,
  active: ActiveJob,
  allowUncertain: boolean,
  draft?: NarrationDraft,
  apply = false,
  decision: z.infer<typeof assemblyDecision> = {},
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
      const assembled: Awaited<ReturnType<typeof generateJobAudio>> & {
        fit?: z.infer<typeof fit>;
      } = apply
        ? await assembleNarrationFragments({
            ...fragmentOptions(variant, job),
            requestedDuration: job.requestedDuration,
            speed: job.speed,
            approvedSpeed: job.approvedSpeed,
            signal,
          })
        : await generateJobAudio(
            variant,
            active,
            allowUncertain,
            false,
            fetch,
            decision.allowPauseRecognition,
          );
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

function ownJob(job: StoredJob, signal?: AbortSignal): ActiveJob {
  const controller = new AbortController();
  const active = {
    job,
    controller,
    signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
  };
  activeJobs.set(job.variantId, active);
  return active;
}

function releaseJob(lock: Lock) {
  activeJobs.delete(lock.variantId);
  lock.unlock();
}

function launchJob(
  folder: string,
  job: StoredJob,
  lock: Lock,
  decision: z.infer<typeof narrationJobDecision> = {},
) {
  const active = ownJob(job);
  void runJob(folder, active, Boolean(decision.allowUncertain), undefined, false, decision)
    .catch(() => undefined)
    .finally(() => releaseJob(lock));
  return jobView(job);
}

async function startNewJob(folder: string, input: JobInput) {
  const lock = tryNarrationLock(folder);
  if (!lock) {
    const running = (await listNarrationJobs(folder)).jobs.find((job) =>
      inProgress.has(job.status),
    );
    if (running) return running;
    throw new Error("Для этого варианта уже выполняется сборка озвучки.");
  }
  try {
    return launchJob(folder, await prepareJob(folder, input, lock), lock, input);
  } catch (error) {
    lock.unlock();
    throw error;
  }
}

export function startNarrationJob(folder: string, input: JobInput) {
  const starting = startingJobs.get(folder);
  if (starting) return starting;
  const launched = startNewJob(folder, input).finally(() => startingJobs.delete(folder));
  startingJobs.set(folder, launched);
  return launched;
}

export async function assembleNarrationJob(folder: string, input: JobInput) {
  if (input.force) throw new Error("Сборка использует готовые дубли.");
  const lock = requireNarrationLock(folder);
  try {
    const job = await prepareJob(folder, input, lock, undefined, true);
    return launchJob(folder, job, lock, input);
  } catch (error) {
    lock.unlock();
    throw error;
  }
}

async function fragmentInputs(folder: string, allowEmpty = false, variant = folder) {
  return readInputs(folder, variant, {}, randomUUID(), allowEmpty, folder);
}

export async function listNarrationFragments(folder: string, variant = folder) {
  const { plan, previous, published } = await fragmentInputs(folder, true, variant);
  const variantId = readNarrationVariantId(variant);
  const catalogue = await takeCatalogue(variant, variantId, plan, previous);
  const store = variantId && fragmentOptions(variant, { id: variantId, variantId, plan });
  const activeTakes: (FragmentTakeAudio | undefined)[] = [];
  for (const fragment of plan.fragments) {
    activeTakes.push(store ? (await inspectFragment(store, fragment, false)).source : undefined);
  }
  const publishedIntervals =
    published?.plan.hash === plan.hash &&
    published.plan.fragments.length === plan.fragments.length &&
    published.plan.fragments.every(
      (fragment, index) =>
        fragment.id === plan.fragments[index]?.id &&
        fragment.selectedTake?.id === activeTakes[index]?.take.id,
    )
      ? published.assembled?.intervals
      : undefined;
  let position = 0;
  let contiguous = true;
  const fragments = [];
  for (const [index, fragment] of plan.fragments.entries()) {
    const takes = catalogue[index]!.map((take) => takeView(take, fragment, plan));
    const active = activeTakes[index];
    const recorded = publishedIntervals?.[String(index)];
    const duration = active?.duration;
    const start = recorded?.start ?? (duration && contiguous ? position : undefined);
    const end = recorded?.end ?? (start !== undefined && duration ? start + duration : undefined);
    if (end === undefined) contiguous = false;
    else position = end;
    const status = active
      ? ("ready" as const)
      : takes.length
        ? ("changed" as const)
        : ("missing" as const);
    fragments.push({
      id: fragment.id,
      text: fragment.text,
      synthesisText: fragment.synthesisText,
      status,
      duration,
      start,
      end,
      activeTake: active?.take.id,
      takes,
    });
  }
  return { fragments };
}

async function fragmentTake(folder: string, fragmentId: string, takeId: string, variant = folder) {
  const { plan, previous } = await fragmentInputs(folder, false, variant);
  const { index, fragment } = requireFragment(plan, fragmentId);
  const catalogue = await takeCatalogue(variant, readNarrationVariantId(variant), plan, previous);
  return { fragment, take: requireTake(catalogue[index]!, takeId) };
}

export async function narrationTakeAudio(folder: string, fragmentId: string, takeId: string) {
  const { take } = await fragmentTake(folder, fragmentId, takeId);
  return Bun.file(take.audio.path, {
    type: take.audio.extension === "wav" ? "audio/wav" : "audio/mpeg",
  });
}

export async function chooseNarrationTake(
  folder: string,
  fragmentId: string,
  takeId: string,
  variant = folder,
) {
  const lock = requireNarrationLock(variant);
  try {
    const { fragment, take } = await fragmentTake(folder, fragmentId, takeId, variant);
    await selectNarrationTake(folder, fragment, take);
    return await listNarrationFragments(folder, variant);
  } finally {
    lock.unlock();
  }
}

type TakeInput = z.infer<typeof narrationTakeInput>;

async function prepareNarrationTake(
  folder: string,
  variant: string,
  lock: Lock,
  fragmentId: string,
  { mode, originalTake }: TakeInput,
) {
  const input = await fragmentInputs(folder, false, variant);
  const { fragment, index } = requireFragment(input.plan, fragmentId);
  const id = randomUUID();
  const catalogue = originalTake
    ? await takeCatalogue(variant, lock.variantId, input.plan, input.previous)
    : undefined;
  const original = originalTake ? requireTake(catalogue![index]!, originalTake) : undefined;
  const selection = original
    ? {
        provider: original.provider,
        model: original.model,
        voice: original.voice,
        instructions: original.instructions,
      }
    : input.selection;
  const settings = original ? await speechProvider(selection.provider, selection) : input.settings;
  const planned = original
    ? planNarrationFragments({
        ...selection,
        instructionField: original.instructionField,
        audioTags: speechModelFor(settings)?.capabilities.audioTags,
        pronunciation: input.pronunciation,
        text: fragment.text,
      })
    : input.plan;
  if (original && planned.fragments.length !== 1)
    throw new Error("Текст фрагмента превышает предел выбранной модели.");
  const target = original ? planned.fragments[0]! : fragment;
  const matchesOriginal = original?.synthesisText === target.synthesisText;
  const storeId = matchesOriginal ? original.reference.fragmentId : target.id;
  const selectedTake =
    mode === "new" ? undefined : matchesOriginal ? original.reference : target.selectedTake;
  const plan = {
    ...planned,
    fragments: [
      {
        ...target,
        id: storeId,
        takeKey: mode === "new" ? digest(storeId + id) : target.takeKey,
        selectedTake,
        pauses: undefined,
      },
    ],
  };
  const progress = await inspectNarrationFragments(
    fragmentOptions(variant, {
      id,
      variantId: lock.variantId,
      plan,
    }),
  );
  if (!progress.ready) ensureSynthesisAvailable(settings);
  const job: StoredJob = {
    id,
    kind: "clip",
    fragment: fragmentId,
    variantId: lock.variantId,
    status: "queued",
    createdAt: new Date().toISOString(),
    selection,
    plan,
    textVersion: input.version,
    sourceDigest: digest(input.source),
  };
  trackNarrationStorage(lock);
  await saveJob(variant, job);
  return job;
}

export async function startNarrationTake(folder: string, fragmentId: string, input: TakeInput) {
  const lock = requireNarrationLock(folder);
  try {
    return launchJob(
      folder,
      await prepareNarrationTake(folder, folder, lock, fragmentId, input),
      lock,
    );
  } catch (error) {
    lock.unlock();
    throw error;
  }
}

export async function createDraftNarrationTake(
  folder: string,
  variant: string,
  fragmentId: string,
  input: TakeInput,
  signal: AbortSignal,
) {
  const lock = requireNarrationLock(variant);
  try {
    const job = await prepareNarrationTake(folder, variant, lock, fragmentId, input);
    await runJob(variant, ownJob(job, signal), false);
    return {
      job: jobView(job),
      take: job.plan.fragments[0]?.selectedTake?.id,
    };
  } finally {
    releaseJob(lock);
  }
}

export async function createNarration(
  folder: string,
  requestedDuration?: number,
  signal?: AbortSignal,
  draft?: NarrationDraft,
  assembly: z.infer<typeof assemblyDecision> & { speed?: number; readyOnly?: boolean } = {},
) {
  const variant = draft?.variantFolder ?? folder;
  const lock = tryNarrationLock(variant);
  if (!lock) throw new Error("Озвучка проекта уже создаётся.");
  try {
    const job = await prepareJob(
      folder,
      { duration: requestedDuration, ...assembly },
      lock,
      draft,
      assembly.readyOnly,
    );
    return await runJob(folder, ownJob(job, signal), false, draft, false, {
      ...assembly,
      allowTimingRecognition: assembly.allowTimingRecognition ?? true,
    });
  } finally {
    releaseJob(lock);
  }
}

export async function createNarrationClip({
  folder,
  variant,
  lock,
  settings,
  text,
  pronunciation,
  signal,
  fetcher,
}: {
  folder: string;
  variant: string;
  lock: Lock;
  settings: Awaited<ReturnType<typeof speechProvider>>;
  text: string;
  pronunciation: NarrationPronunciation[];
  signal: AbortSignal;
  fetcher: typeof fetch;
}) {
  const selection = effectiveSpeechSelection(settings);
  const plan = planNarrationFragments({
    ...selection,
    ...synthesisInstructions(settings),
    audioTags: speechModelFor(settings)?.capabilities.audioTags,
    text,
    pronunciation,
  });
  const { file, duration } = await createPlannedNarrationClip({
    folder,
    variant,
    lock,
    text,
    selection,
    plan,
    signal,
    fetcher,
  });
  return { file, duration };
}

export async function createPlannedNarrationClip({
  folder,
  variant,
  lock,
  text,
  selection,
  plan,
  signal,
  fetcher,
}: {
  folder: string;
  variant: string;
  lock: Lock;
  text: string;
  selection: StoredJob["selection"];
  plan: NarrationFragmentPlan;
  signal: AbortSignal;
  fetcher: typeof fetch;
}) {
  const previous = (await savedJobs(variant)).find(
    (job) => job.kind === "clip" && job.plan.hash === plan.hash && job.status !== "completed",
  );
  const job: StoredJob = previous ?? {
    id: randomUUID(),
    kind: "clip",
    variantId: lock.variantId,
    status: "queued",
    createdAt: new Date().toISOString(),
    selection,
    plan,
    textVersion: digest(text),
    sourceDigest: "",
  };
  job.status = "queued";
  job.message = undefined;
  await saveJob(variant, job);
  const active = ownJob(job, signal);
  try {
    const audio = await generateJobAudio(variant, active, false, true, fetcher);
    active.signal.throwIfAborted();
    if (audio.pauseIssue) throw new NarrationFragmentError("local", audio.pauseIssue.message);
    const file = await stageNarrationAudio(folder, audio.path, audio.source?.extension ?? "wav");
    active.signal.throwIfAborted();
    await rm(jobLocation(variant, job.id), { recursive: true, force: true });
    return { file, duration: audio.duration, takes: audio.takes };
  } catch (error) {
    await recordJobFailure(variant, active, error);
    throw error;
  } finally {
    activeJobs.delete(job.variantId);
  }
}

async function requireJob(folder: string, id: string) {
  const job = await loadJob(folder, id);
  if (!job) throw new Error("Запись озвучки не найдена.");
  return job;
}

export async function cancelNarrationJob(folder: string, id: string) {
  const job = await requireJob(folder, id);
  const active = activeJobs.get(job.variantId);
  if (!active || active.job.id !== id) {
    const state = await listNarrationJobs(folder);
    if (state.active === id) throw new Error("Сборка выполняется в другом экземпляре Studio.");
    return state.jobs.find((candidate) => candidate.id === id) ?? jobView(job);
  }
  active.controller.abort();
  return { ...jobView(active.job, active.progress), cancelling: true };
}

export async function resumeNarrationJob(
  folder: string,
  id: string,
  decision: z.infer<typeof narrationJobDecision>,
) {
  const lock = requireNarrationLock(folder);
  try {
    const job = await requireJob(folder, id);
    if (job.status === "completed" || job.status === "stale")
      throw new Error("Запись уже собрана. Её можно прослушать или применить.");
    const { allowUncertain, allowPauseRecognition, approvedSpeed } = decision;
    if (approvedSpeed !== undefined && job.fit?.requiredSpeed !== approvedSpeed)
      throw new Error("Скорость этой сборки изменилась. Проверьте расчёт перед подтверждением.");
    if (allowPauseRecognition && !job.pauseIssue?.canRecognize)
      throw new Error("Для этой сборки распознавание слов недоступно.");
    if (job.fit || job.pauseIssue) {
      if (approvedSpeed === undefined && !allowPauseRecognition) {
        lock.unlock();
        return jobView(job);
      }
      await verifyAgainstSnapshot(folder, job)();
      job.assembled = undefined;
      job.approvedSpeed = approvedSpeed ?? job.approvedSpeed;
    }
    const progress = job.assembled
      ? undefined
      : await inspectNarrationFragments(fragmentOptions(folder, job));
    if (progress?.unknown && !allowUncertain)
      return releaseAfterRecovery(
        lock,
        { ...job, status: "uncertain", message: uncertainMessage },
        progress,
      );
    job.status = "queued";
    job.message = undefined;
    await saveJob(folder, job);
    return launchJob(folder, job, lock, decision);
  } catch (error) {
    lock.unlock();
    throw error;
  }
}

function releaseAfterRecovery(lock: Lock, job: StoredJob, progress: NarrationFragmentProgress) {
  lock.unlock();
  return jobView(job, progress);
}

export async function applyNarrationJob(folder: string, id: string) {
  const lock = requireNarrationLock(folder);
  try {
    const job = await requireJob(folder, id);
    if (job.kind === "clip") throw new Error("Реплика доступна в чате и для прослушивания.");
    if (job.pauseIssue) throw new Error(job.pauseIssue.message);
    if (!job.assembled) throw new Error("Сначала завершите сборку записи.");
    await runJob(folder, ownJob(job), false, undefined, true);
    return jobView(job);
  } finally {
    releaseJob(lock);
  }
}

export async function deleteNarrationJob(folder: string, id: string) {
  const lock = requireNarrationLock(folder);
  try {
    await requireJob(folder, id);
    await rm(jobLocation(folder, id), { recursive: true, force: true });
    return { deleted: true as const };
  } finally {
    lock.unlock();
  }
}

export async function narrationJobAudio(folder: string, id: string, signal: AbortSignal) {
  const job = await requireJob(folder, id);
  const options = fragmentOptions(folder, job);
  const assembled = await findAssembledAudio(folder, job);
  if (assembled) return Bun.file(assembled.path);
  if (!(await inspectNarrationFragments(options)).ready)
    throw new Error("Готовых фрагментов пока нет.");
  const { path } = await assembleNarrationFragments({
    ...options,
    readyOnly: true,
    requestedDuration: job.assembled ? job.requestedDuration : undefined,
    signal,
  });
  return Bun.file(path);
}

async function publishedAudio(folder: string, job: StoredJob) {
  if (!job.publishedFile) return;
  const path = projectPath(folder, job.publishedFile);
  if (!(await lstat(path, { throwIfNoEntry: false }))?.isFile()) return;
  return projectPath(await realpath(folder), await realpath(path));
}

async function findAssembledAudio(folder: string, job: StoredJob) {
  if (!job.assembled) return;
  const { file, duration } = job.assembled;
  const published = await publishedAudio(folder, job);
  if (published) return { path: published, duration };
  const path = join(jobLocation(folder, job.id), file);
  if ((await lstat(path, { throwIfNoEntry: false }))?.isFile()) return { path, duration };
}

export async function copyNarrationHistory(source: string, destination: string) {
  if (!readNarrationVariantId(source)) return;
  const original = requireNarrationLock(source);
  try {
    const duplicate = requireNarrationLock(destination);
    try {
      await copyReadyNarrationTakes(original, duplicate);
      await copyNarrationSelections(source, destination);
      for (const job of await savedJobs(source)) {
        if (job.kind === "clip" || !job.assembled || inProgress.has(job.status)) continue;
        const audio = await findAssembledAudio(source, job);
        if (!audio) continue;
        if (
          !(await publishedAudio(source, job)) &&
          !(await copyProjectFile(
            destination,
            `.bestgen-narration/jobs/${job.id}/${job.assembled.file}`,
            audio.path,
          ))
        )
          throw new Error("Не удалось скопировать дорожку озвучки варианта.");
        await saveJob(destination, { ...job, variantId: duplicate.variantId });
      }
      trackNarrationStorage(duplicate);
    } finally {
      duplicate.unlock();
    }
  } finally {
    original.unlock();
  }
}

export async function clearCompletedNarrationIntermediates() {
  for (const root of registeredNarrationRoots()) {
    if (!(await lstat(root, { throwIfNoEntry: false }))?.isDirectory()) continue;
    const folder = dirname(root);
    const lock = tryNarrationLock(folder);
    if (!lock) continue;
    try {
      for (const job of await savedJobs(folder)) {
        if (job.status !== "completed" || !job.assembled) continue;
        const directory = jobLocation(folder, job.id);
        const path = join(directory, job.assembled.file);
        const published = await publishedAudio(folder, job);
        const duplicate = await lstat(path, { throwIfNoEntry: false });
        if (published && duplicate?.isFile() && duplicate.size === (await lstat(published)).size)
          await rm(path, { force: true });
        await rm(join(directory, "preview.wav"), { force: true });
      }
    } finally {
      lock.unlock();
    }
  }
}
