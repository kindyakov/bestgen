import { randomUUID } from "node:crypto";
import { lstat, readFile, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { narrationTrack } from "@bestgen/hyperframes/editing";
import { z } from "@hono/zod-openapi";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import {
  assembleNarrationFragments,
  inspectNarrationFragments,
  NarrationFragmentError,
  planNarrationFragments,
  runNarrationFragments,
  type NarrationFragmentPlan,
  type NarrationFragmentProgress,
} from "./narration-fragments";
import { digest } from "./narration-pending";
import { publishNarration, readComposition, type NarrationDraft } from "./narration-publication";
import {
  narrationId,
  narrationPronunciation,
  narrationState,
  readNarrationVariantId,
  requireNarrationLock,
  trackNarrationStorage,
  tryNarrationLock,
} from "./narration-storage";
import { narrationSelection, speechProvider } from "./speech-provider";
import { ensureSynthesisAvailable, synthesizeSpeech } from "./speech-synthesis";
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
const audioPath = z.string().regex(/^[\w.-]+\.wav$/i);
const storedJob = z.object({
  id: narrationId,
  variantId: narrationId,
  status: jobStatus,
  createdAt: z.iso.datetime(),
  selection: narrationSelection,
  plan: narrationSelection.extend({
    hash: z.hash("sha256"),
    fragments: z.array(
      z.object({
        id: z.hash("sha256"),
        takeKey: z.hash("sha256"),
        text: z.string(),
        synthesisText: z.string(),
        pronunciation: z.array(z.object({ word: z.string(), pronunciation: z.string() })),
      }),
    ),
  }),
  requestedDuration: duration.optional(),
  sourceDigest: z.string(),
  textVersion: z.string(),
  message: z.string().optional(),
  assembled: z.object({ file: audioPath, duration: z.number().positive() }).optional(),
});
type StoredJob = z.infer<typeof storedJob>;
type Lock = ReturnType<typeof requireNarrationLock>;
type ActiveJob = {
  job: StoredJob;
  controller: AbortController;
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

export const narrationJobInput = z
  .object({
    duration: duration.optional(),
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
    status: jobStatus,
    createdAt: z.string(),
    totalFragments: z.number().int().nonnegative(),
    readyFragments: z.number().int().nonnegative(),
    duration: z.number().nonnegative(),
    hasAudio: z.boolean(),
    message: z.string().optional(),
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

async function savedPlan(folder: string) {
  return (await savedJobs(folder))[0]?.plan;
}

async function readInputs(folder: string, variantFolder: string, input: JobInput, id: string) {
  const { text, version } = await readBriefField(folder, "narration");
  if (!text.trim()) throw new Error("Сначала сохраните текст диктора.");
  const [settings, source, pronunciation, previous] = await Promise.all([
    variantSpeechProvider(variantFolder),
    readComposition(folder),
    narrationPronunciation(variantFolder),
    savedPlan(variantFolder),
  ]);
  const selection = effectiveSpeechSelection(settings);
  const plan = planNarrationFragments({
    ...selection,
    text,
    pronunciation,
    previous,
    forceNew: input.force ? id : undefined,
  });
  return { settings, selection, source, text, version, plan };
}

function fingerprint(plan: NarrationFragmentPlan, duration?: number) {
  return digest(JSON.stringify([plan.hash, duration]));
}

export async function planNarrationJob(folder: string, input: JobInput) {
  const id = randomUUID();
  const { text, plan } = await readInputs(folder, folder, input, id);
  const variantId = readNarrationVariantId(folder);
  const progress =
    variantId &&
    (await inspectNarrationFragments(fragmentOptions(folder, { id, variantId, plan })));
  const readyFragments = (progress && progress.ready) || 0;
  return {
    characters: [...text].length,
    totalFragments: plan.fragments.length,
    readyFragments,
    newFragments: plan.fragments.length - readyFragments,
    fingerprint: fingerprint(plan, input.duration),
  };
}

function jobView(job: StoredJob, progress?: NarrationFragmentProgress): NarrationJob {
  const totalFragments = job.plan.fragments.length;
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    totalFragments,
    readyFragments: progress?.ready ?? (job.assembled ? totalFragments : 0),
    duration: job.assembled?.duration ?? progress?.duration ?? 0,
    hasAudio: Boolean(job.assembled || progress?.ready),
    message: job.message,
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

async function jobViewOnDisk(
  folder: string,
  job: StoredJob,
  current: string | undefined,
  locked: boolean,
) {
  const running = activeJobs.get(job.variantId);
  if (running?.job.id === job.id)
    return {
      ...jobView(running.job, running.progress),
      cancelling: running.controller.signal.aborted,
    };
  if (job.id === current) return jobView({ ...job, status: "completed", message: undefined });
  if (job.assembled && !inProgress.has(job.status)) return jobView(job);
  const progress = await inspectNarrationFragments(fragmentOptions(folder, job));
  if (progress.unknown && (locked || !inProgress.has(job.status)))
    return jobView({ ...job, status: "uncertain", message: uncertainMessage }, progress);
  if (locked && inProgress.has(job.status)) {
    const status = job.assembled ? "stale" : "cancelled";
    const message = job.assembled ? staleMessage : interruptedMessage;
    return jobView({ ...job, status, message }, progress);
  }
  return jobView(job, progress);
}

export async function listNarrationJobs(folder: string) {
  const jobs = await savedJobs(folder);
  if (!jobs.length) return { jobs: [] };
  const current = compositionJob(await readComposition(folder));
  const lock = jobs.some((job) => inProgress.has(job.status))
    ? tryNarrationLock(folder)
    : undefined;
  try {
    const views = await Promise.all(
      jobs.map((job) => jobViewOnDisk(folder, job, current, Boolean(lock))),
    );
    return { jobs: views, active: views.find((job) => inProgress.has(job.status))?.id };
  } finally {
    lock?.unlock();
  }
}

async function prepareJob(folder: string, input: JobInput, lock: Lock, draft?: NarrationDraft) {
  const variant = draft?.variantFolder ?? folder;
  const id = randomUUID();
  const inputs = await readInputs(folder, variant, input, id);
  if (input.fingerprint && fingerprint(inputs.plan, input.duration) !== input.fingerprint)
    throw new Error("Параметры озвучки изменились. Обновите оценку перед запуском.");
  const job: StoredJob = {
    id,
    variantId: lock.variantId,
    status: "queued",
    createdAt: new Date().toISOString(),
    selection: inputs.selection,
    plan: inputs.plan,
    requestedDuration: input.duration,
    sourceDigest: digest(draft?.originalSource ?? inputs.source),
    textVersion: draft?.originalTextVersion ?? inputs.version,
  };
  const progress = await inspectNarrationFragments(fragmentOptions(variant, job));
  if (progress.ready < progress.total) ensureSynthesisAvailable(inputs.settings);
  trackNarrationStorage(lock);
  await saveJob(variant, job);
  return job;
}

function verifyAgainstSnapshot(folder: string, job: StoredJob, snapshotFolder = folder) {
  return async () => {
    const { text, version } = await readBriefField(folder, "narration");
    const source = await readComposition(folder);
    if (version !== job.textVersion || digest(source) !== job.sourceDigest)
      throw new StaleNarration();
    const [pronunciation, current] = await Promise.all([
      narrationPronunciation(folder),
      variantSpeechProvider(folder),
    ]);
    const snapshotText =
      snapshotFolder === folder ? text : (await readBriefField(snapshotFolder, "narration")).text;
    const plan = planNarrationFragments({
      ...effectiveSpeechSelection(current),
      text: snapshotText,
      pronunciation,
      previous: job.plan,
    });
    if (plan.hash !== job.plan.hash) throw new StaleNarration();
  };
}

async function runJob(
  folder: string,
  active: ActiveJob,
  allowUncertain: boolean,
  draft?: NarrationDraft,
  apply = false,
) {
  const { job, controller } = active;
  const variant = draft?.variantFolder ?? folder;
  const options = fragmentOptions(variant, job);
  const signal = controller.signal;
  const ensureFresh = apply ? async () => {} : verifyAgainstSnapshot(variant, job, folder);
  try {
    let audio = job.assembled && {
      path: join(options.jobDirectory, job.assembled.file),
      duration: job.assembled.duration,
    };
    if (!audio || !(await lstat(audio.path, { throwIfNoEntry: false }))?.isFile()) {
      if (apply) throw new Error("Сначала завершите сборку записи.");
      const settings = await speechProvider(job.selection.provider, job.selection);
      const progress = await inspectNarrationFragments(options);
      if (progress.ready < progress.total) ensureSynthesisAvailable(settings);
      job.status = "synthesizing";
      job.message = undefined;
      audio = await runNarrationFragments({
        ...options,
        signal,
        allowUnknownRetry: allowUncertain,
        requestedDuration: job.requestedDuration,
        synthesize: ({ synthesisText }, requestSignal) =>
          synthesizeSpeech(synthesisText, fetch, settings, requestSignal),
        onProgress: (progress) => {
          active.progress = progress;
          if (progress.stage) job.status = progress.stage;
        },
      });
      job.assembled = { file: audioPath.parse(basename(audio.path)), duration: audio.duration };
    }
    job.status = "publishing";
    await saveJob(variant, job);
    const publishInputs = await readBriefField(folder, "narration");
    const source = await readComposition(folder);
    await ensureFresh();
    signal.throwIfAborted();
    const staged = await publishNarration({
      folder,
      source,
      textVersion: publishInputs.version,
      audio,
      settings: job.selection,
      draft,
      jobId: job.id,
      signal,
      ensureFresh,
    });
    job.status = draft ? "stale" : "completed";
    job.message = undefined;
    await saveJob(variant, job);
    return staged;
  } catch (error) {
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
    await saveJob(variant, job).catch(() => undefined);
    throw error;
  }
}

function ownJob(job: StoredJob, signal?: AbortSignal): ActiveJob {
  const controller = new AbortController();
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  const active = { job, controller };
  activeJobs.set(job.variantId, active);
  return active;
}

function releaseJob(lock: Lock) {
  activeJobs.delete(lock.variantId);
  lock.unlock();
}

function launchJob(folder: string, job: StoredJob, lock: Lock, allowUncertain = false) {
  const active = ownJob(job);
  void runJob(folder, active, allowUncertain)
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
    return launchJob(folder, await prepareJob(folder, input, lock), lock);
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

export async function createNarration(
  folder: string,
  requestedDuration?: number,
  signal?: AbortSignal,
  draft?: NarrationDraft,
) {
  const variant = draft?.variantFolder ?? folder;
  const lock = tryNarrationLock(variant);
  if (!lock) throw new Error("Озвучка проекта уже создаётся.");
  try {
    const job = await prepareJob(folder, { duration: requestedDuration }, lock, draft);
    return await runJob(folder, ownJob(job, signal), false, draft);
  } finally {
    releaseJob(lock);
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

export async function resumeNarrationJob(folder: string, id: string, allowUncertain: boolean) {
  const lock = requireNarrationLock(folder);
  try {
    const job = await requireJob(folder, id);
    if (job.status === "completed" || job.status === "stale")
      throw new Error("Запись уже собрана. Её можно прослушать или применить.");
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
    return launchJob(folder, job, lock, allowUncertain);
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
  if (job.assembled) {
    const path = join(options.jobDirectory, job.assembled.file);
    if ((await lstat(path, { throwIfNoEntry: false }))?.isFile()) return Bun.file(path);
  }
  if (!(await inspectNarrationFragments(options)).ready)
    throw new Error("Готовых фрагментов пока нет.");
  const { path } = await assembleNarrationFragments({ ...options, readyOnly: true, signal });
  return Bun.file(path);
}
