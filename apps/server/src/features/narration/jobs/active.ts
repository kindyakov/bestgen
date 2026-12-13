import type { NarrationFragmentProgress } from "../fragments/synthesis";
import type { StoredJob } from "../persistence/job-record";

export type ActiveNarrationJob = {
  job: StoredJob;
  controller: AbortController;
  signal: AbortSignal;
  progress?: NarrationFragmentProgress;
};

const activeJobs = new Map<string, ActiveNarrationJob>();

export function activeJob(variantId: string) {
  return activeJobs.get(variantId);
}

export async function withActiveJob<T>(
  job: StoredJob,
  signal: AbortSignal | undefined,
  run: (active: ActiveNarrationJob) => Promise<T>,
) {
  const controller = new AbortController();
  const active = {
    job,
    controller,
    signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
  };
  activeJobs.set(job.variantId, active);
  try {
    return await run(active);
  } finally {
    activeJobs.delete(job.variantId);
  }
}
