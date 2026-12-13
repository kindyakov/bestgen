import type { NarrationFragmentProgress } from "../fragments/synthesis";
import type { StoredJob } from "../persistence/job-record";
import type { NarrationJob } from "./contract";

export function jobView(job: StoredJob, progress?: NarrationFragmentProgress): NarrationJob {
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
