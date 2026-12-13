import { rm } from "node:fs/promises";
import { z } from "@hono/zod-openapi";
import {
  assembleNarrationFragments,
  inspectNarrationFragments,
  type NarrationFragmentProgress,
} from "../fragments/synthesis";
import { readComposition, type NarrationDraft } from "../recording/publication";
import { requireNarrationLock, tryNarrationLock } from "../persistence/variant";
import { inProgress, type StoredJob } from "../persistence/job-record";
import {
  assemblyDecision,
  narrationJobDecision,
  type NarrationJob,
  type JobInput,
} from "./contract";
import { type Lock, activeJobs, ownJob, releaseJob } from "./active";
import { interruptedMessage, runJob, launchJob } from "./execution";
import {
  jobLocation,
  fragmentOptions,
  saveJob,
  savedJobs,
  compositionJob,
  requireJob,
  findAssembledAudio,
} from "../persistence/jobs";
import { jobView } from "./view";
import { prepareJob, verifyAgainstSnapshot } from "./input";

const startingJobs = new Map<string, Promise<NarrationJob>>();

const uncertainMessage =
  "Провайдер мог принять запрос. Подтвердите возможное повторное списание, чтобы продолжить.";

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
