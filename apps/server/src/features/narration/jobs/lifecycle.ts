import { rm } from "node:fs/promises";
import { withProjectFileMutation } from "../../projects/file-transaction";
import { readTurnReceipt, turnIdentity } from "../../agent-turns/turn-receipt";
import { loadPendingNarration } from "../persistence/pending";
import {
  assembleNarrationFragments,
  inspectNarrationFragments,
  type NarrationFragmentProgress,
} from "../fragments/synthesis";
import { readComposition, type NarrationDraft } from "../recording/publication";
import {
  requireNarrationLock,
  tryNarrationLock,
  tryNarrationPreviewLock,
  type NarrationLock,
} from "../persistence/variant";
import { inProgress, type StoredJob } from "../persistence/job-record";
import type { AssemblyDecision, JobDecision, NarrationJob, JobInput } from "./contract";
import { activeJob } from "./active";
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
import { jobRecognitionProviders } from "../recording/job-timing";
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
  const running = activeJob(job.variantId);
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

async function protectedNarrationJobs(
  folder: string,
  source: string,
  withinProjectMutation = false,
) {
  const protectedJobs = new Map<string, string>();
  const receipts = await Promise.all(
    turnIdentity.shape.engine.options.map((engine) =>
      readTurnReceipt(folder, engine, { withinProjectMutation }),
    ),
  );
  for (const receipt of receipts) {
    const index = receipt?.files.find(({ path }) => path === "index.html");
    const id =
      index?.before && compositionJob(Buffer.from(index.before, "base64").toString("utf8"));
    if (id) protectedJobs.set(id, "Эта сборка нужна для отмены правки агента.");
  }
  const pending = await loadPendingNarration(folder, source);
  if (pending?.jobId) protectedJobs.set(pending.jobId, "Эта сборка ожидает синхронизации.");
  const current = compositionJob(source);
  if (current) protectedJobs.set(current, "Эта сборка используется в текущей композиции.");
  return protectedJobs;
}

export async function listNarrationJobs(folder: string) {
  let jobs = await savedJobs(folder);
  if (!jobs.length) return { jobs: [] };
  const lock = jobs.some((job) => inProgress.has(job.status))
    ? tryNarrationLock(folder)
    : undefined;
  try {
    if (lock) jobs = await savedJobs(folder);
    const source = await readComposition(folder);
    const current = compositionJob(source);
    const protectedJobs = await protectedNarrationJobs(folder, source);
    const views = await Promise.all(
      jobs.map(async (job) => {
        const view = await jobViewOnDisk(folder, job, current, Boolean(lock));
        view.deletionBlocked = protectedJobs.get(job.id);
        if (view.pauseIssue || view.timingIssue)
          view.recognitionProviders = await jobRecognitionProviders(folder, job);
        return view;
      }),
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
  assembly: AssemblyDecision & { speed?: number; readyOnly?: boolean } = {},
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
    return await runJob(folder, job, {
      signal,
      draft,
      decision: {
        ...assembly,
        allowTimingRecognition: assembly.allowTimingRecognition ?? true,
      },
    });
  } finally {
    lock.unlock();
  }
}

export async function cancelNarrationJob(folder: string, id: string) {
  const job = await requireJob(folder, id);
  const active = activeJob(job.variantId);
  if (!active || active.job.id !== id) {
    const state = await listNarrationJobs(folder);
    if (state.active === id) throw new Error("Сборка выполняется в другом экземпляре Studio.");
    return state.jobs.find((candidate) => candidate.id === id) ?? jobView(job);
  }
  active.controller.abort();
  return { ...jobView(active.job, active.progress), cancelling: true };
}

export async function resumeNarrationJob(folder: string, id: string, decision: JobDecision) {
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
      if (job.kind !== "clip") await verifyAgainstSnapshot(folder, job)();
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

function releaseAfterRecovery(
  lock: NarrationLock,
  job: StoredJob,
  progress: NarrationFragmentProgress,
) {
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
    await runJob(folder, job, { apply: true });
    return jobView(job);
  } finally {
    lock.unlock();
  }
}

export async function deleteNarrationJob(folder: string, id: string) {
  const lock = requireNarrationLock(folder);
  let releasePreview: (() => void) | undefined;
  try {
    releasePreview = tryNarrationPreviewLock(folder);
    if (!releasePreview) throw new Error("Сначала завершите прослушивание озвучки.");
    return await withProjectFileMutation(folder, async () => {
      await requireJob(folder, id);
      const source = await readComposition(folder);
      const blocked = (await protectedNarrationJobs(folder, source, true)).get(id);
      if (blocked) throw new Error(blocked);
      await rm(jobLocation(folder, id), { recursive: true, force: true });
      return { deleted: true as const };
    });
  } finally {
    releasePreview?.();
    lock.unlock();
  }
}

export async function narrationJobAudio(folder: string, id: string, signal: AbortSignal) {
  const job = await requireJob(folder, id);
  const assembled = await findAssembledAudio(folder, job);
  if (assembled) return { file: Bun.file(assembled.path) };
  const release = tryNarrationPreviewLock(folder);
  if (!release) throw new Error("Подождите завершения текущего прослушивания озвучки.");
  try {
    const options = fragmentOptions(folder, await requireJob(folder, id));
    if (!(await inspectNarrationFragments(options)).ready)
      throw new Error("Готовых фрагментов пока нет.");
    const { path } = await assembleNarrationFragments({
      ...options,
      readyOnly: true,
      requestedDuration: job.assembled ? job.requestedDuration : undefined,
      signal,
    });
    return { file: Bun.file(path), release };
  } catch (error) {
    release();
    throw error;
  }
}
