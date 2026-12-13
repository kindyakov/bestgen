import type { NarrationFragmentProgress } from "../fragments/synthesis";
import { requireNarrationLock } from "../persistence/variant";
import type { StoredJob } from "../persistence/job-record";

export type Lock = ReturnType<typeof requireNarrationLock>;

export type ActiveJob = {
  job: StoredJob;
  controller: AbortController;
  signal: AbortSignal;
  progress?: NarrationFragmentProgress;
};

export const activeJobs = new Map<string, ActiveJob>();

export function ownJob(job: StoredJob, signal?: AbortSignal): ActiveJob {
  const controller = new AbortController();
  const active = {
    job,
    controller,
    signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
  };
  activeJobs.set(job.variantId, active);
  return active;
}

export function releaseJob(lock: Lock) {
  activeJobs.delete(lock.variantId);
  lock.unlock();
}
