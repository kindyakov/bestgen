import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { NarrationFragmentError } from "../providers/request-error";
import {
  planNarrationFragments,
  type NarrationFragmentPlan,
  type NarrationPronunciation,
} from "../fragments/plan";
import { digest } from "../persistence/pending";
import { stageNarrationAudio } from "../recording/publication";
import { speechModelFor, speechProvider } from "../providers/settings";
import { synthesisInstructions } from "../providers/synthesis";
import { effectiveSpeechSelection } from "../providers/variant";
import type { StoredJob } from "../persistence/job-record";
import { type Lock, activeJobs, ownJob } from "./active";
import { jobLocation, saveJob, savedJobs } from "../persistence/jobs";
import { generateJobAudio, recordJobFailure } from "./execution";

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
