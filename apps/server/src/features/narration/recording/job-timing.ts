import { timingForTakes } from "../timing/assembly";
import { inspectFragment, type FragmentTakeAudio } from "../persistence/takes";
import { spokenNarrationText } from "../fragments/script";
import type { PendingNarration } from "../persistence/pending";
import { retryNarrationTiming as retrySavedTiming } from "./publication";
import { speechProvider } from "../providers/settings/studio";
import type { StoredJob } from "../persistence/job-record";
import { fragmentOptions, loadJob, compositionJob } from "../persistence/jobs";
import { verifyAgainstSnapshot } from "../jobs/input";

export async function publishedNarrationParts(folder: string, source: string) {
  const id = compositionJob(source);
  const job = id && (await loadJob(folder, id));
  if (!job) return;
  return job.plan.fragments.map((fragment) => ({
    text: fragment.spokenText ?? spokenNarrationText(fragment.synthesisText),
    fragmentId: fragment.id,
  }));
}

export async function jobSpeechWords(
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

export function retryNarrationTiming(
  folder: string,
  signal?: AbortSignal,
  publishDraft?: NonNullable<Parameters<typeof retrySavedTiming>[2]>["publishDraft"],
) {
  return retrySavedTiming(folder, signal, {
    publishDraft,
    words: (pending) => publishedNarrationWords(folder, "", true, signal, pending),
    verify: async (pending) => {
      const job = pending.jobId && (await loadJob(folder, pending.jobId));
      if (job && job.localOnly && !pending.draft) await verifyAgainstSnapshot(folder, job)();
    },
  });
}
