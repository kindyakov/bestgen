import { estimateCaptions } from "../timing/captions";
import { NarrationTimingIssue, timingForTakes } from "../timing/assembly";
import { recognitionProviderNames, unknownRecognitionProvider } from "../timing/take-recognition";
import { readSpeechWords } from "../timing/word-cache";
import { inspectFragment, type FragmentTakeAudio } from "../persistence/takes";
import { spokenNarrationText } from "../fragments/script";
import type { PendingNarration } from "../persistence/pending";
import { retryNarrationTiming as retrySavedTiming } from "./publication";
import { speechProvider } from "../providers/settings/studio";
import type { StoredJob } from "../persistence/job-record";
import { fragmentOptions, loadJob, compositionJob, saveJob } from "../persistence/jobs";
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

async function jobTakes(folder: string, job: StoredJob) {
  const options = fragmentOptions(folder, job);
  const takes: FragmentTakeAudio[] = [];
  for (const fragment of job.plan.fragments) {
    if (!fragment.selectedTake) return;
    const { source } = await inspectFragment(options, fragment, false);
    if (!source) return;
    takes.push(source);
  }
  return takes;
}

export async function jobSpeechWords(
  folder: string,
  job: StoredJob,
  recognize: boolean,
  signal?: AbortSignal,
) {
  const ranges = job.assembled?.timing;
  const takes = ranges?.length ? await jobTakes(folder, job) : undefined;
  if (!takes || !ranges) {
    if (recognize) throw new NarrationTimingIssue(unknownRecognitionProvider, false);
    return;
  }
  return timingForTakes(takes, ranges, recognize, signal);
}

// Caption estimates are display-only. Never use them to resolve phrase cues or cache them as recognition.
export async function jobCaptionWords(folder: string, job: StoredJob, signal: AbortSignal) {
  const precise = await jobSpeechWords(folder, job, false, signal);
  if (precise) return precise;
  const ranges = job.assembled?.timing ?? [];
  const result = [];
  for (const [index, fragment] of job.plan.fragments.entries()) {
    const parts = ranges.filter((r) => r.sourceIndex === index && r.outputEnd > r.outputStart);
    const tokens = (fragment.spokenText ?? spokenNarrationText(fragment.synthesisText))
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const duration = parts.reduce((sum, r) => sum + r.outputEnd - r.outputStart, 0);
    let elapsed = 0;
    for (const { outputStart, outputEnd } of parts) {
      const first = Math.round((tokens.length * elapsed) / duration);
      elapsed += outputEnd - outputStart;
      const count = Math.round((tokens.length * elapsed) / duration) - first;
      result.push(
        ...estimateCaptions(
          tokens.slice(first, first + count).join(" "),
          outputEnd - outputStart,
          outputStart,
        ),
      );
    }
  }
  return result;
}

export async function jobRecognitionProviders(folder: string, job: StoredJob) {
  const options = fragmentOptions(folder, job);
  const providers = new Set<StoredJob["selection"]["provider"]>();
  for (const fragment of job.plan.fragments) {
    if (job.pauseIssue && !job.timingIssue && !fragment.pauses?.some(({ at }) => !at)) continue;
    const { source } =
      (await inspectFragment(options, fragment, false).catch(() => undefined)) ?? {};
    if (!source) return;
    if (await readSpeechWords(source.path)) continue;
    if (!source.provider) return;
    providers.add(source.provider);
  }
  return recognitionProviderNames(providers);
}

export async function recordingRecognitionStatus(folder: string, id: string) {
  const job = await loadJob(folder, id);
  const ranges = job?.assembled?.timing;
  const takes =
    job && ranges?.length ? await jobTakes(folder, job).catch(() => undefined) : undefined;
  if (!takes || !ranges) return { canTranscribe: false };
  const relevant = new Set(ranges.map(({ sourceIndex }) => sourceIndex));
  const uncached = (
    await Promise.all(
      takes.map(async (take, index) =>
        relevant.has(index) && !(await readSpeechWords(take.path)) ? take : undefined,
      ),
    )
  ).filter((take) => take !== undefined);
  const providers = uncached.flatMap(({ provider }) => (provider ? [provider] : []));
  const settings = await Promise.all(
    [...new Set(providers)].map((provider) => speechProvider(provider)),
  );
  return {
    recognitionProviders:
      providers.length === uncached.length ? recognitionProviderNames(providers) : undefined,
    canTranscribe:
      providers.length === uncached.length && settings.every(({ token }) => Boolean(token)),
  };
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
  if (id && recognize) throw new NarrationTimingIssue(unknownRecognitionProvider, false);
}

export function retryNarrationTiming(
  folder: string,
  signal?: AbortSignal,
  publishDraft?: NonNullable<Parameters<typeof retrySavedTiming>[2]>["publishDraft"],
) {
  return retrySavedTiming(folder, signal, {
    publishDraft,
    published: async ({ jobId, file }) => {
      const job = jobId && (await loadJob(folder, jobId));
      if (job)
        await saveJob(folder, {
          ...job,
          status: "completed",
          message: undefined,
          timingIssue: undefined,
          publishedFile: file,
        });
    },
    words: (pending) => publishedNarrationWords(folder, "", true, signal, pending),
    verify: async (pending) => {
      const job = pending.jobId && (await loadJob(folder, pending.jobId));
      if (job && job.localOnly && !pending.draft) await verifyAgainstSnapshot(folder, job)();
    },
  });
}
