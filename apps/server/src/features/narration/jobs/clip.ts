import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { NarrationFragmentError } from "../providers/request-error";
import {
  planNarrationFragments,
  type NarrationFragmentPlan,
  type NarrationPronunciation,
} from "../fragments/plan";
import { narrationScript } from "../fragments/script";
import { inspectNarrationFragments } from "../fragments/synthesis";
import { digest } from "../persistence/digests";
import { stageNarrationAudio } from "../recording/publication";
import type { speechProvider } from "../providers/settings/studio";
import { synthesisInstructions } from "../providers/synthesis";
import { effectiveSpeechSelection } from "../providers/settings/variant";
import type { StoredJob } from "../persistence/job-record";
import type { NarrationLock } from "../persistence/variant";
import { withActiveJob } from "./active";
import { fragmentOptions, jobLocation, saveJob, savedJobs } from "../persistence/jobs";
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
  lock: NarrationLock;
  settings: Awaited<ReturnType<typeof speechProvider>>;
  text: string;
  pronunciation: NarrationPronunciation[];
  signal: AbortSignal;
  fetcher: typeof fetch;
}) {
  const selection = effectiveSpeechSelection(settings);
  const inputs = {
    ...selection,
    ...synthesisInstructions(settings, selection),
    text,
    pronunciation,
  };
  const script = narrationScript(text.trim().replace(/\r\n?/g, "\n"));
  let previous: NarrationFragmentPlan | undefined;
  if (script.pauses.length && script.text.trim()) {
    const candidate = planNarrationFragments({ ...inputs, text: script.text });
    const progress = await inspectNarrationFragments(
      fragmentOptions(variant, { id: lock.variantId, variantId: lock.variantId, plan: candidate }),
    );
    if (progress.ready || progress.unknown) previous = candidate;
  }
  const plan = planNarrationFragments({ ...inputs, previous });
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
  lock: NarrationLock;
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
  return withActiveJob(job, signal, async (active) => {
    try {
      const audio = await generateJobAudio(variant, active, { sourceOnly: true, fetcher });
      active.signal.throwIfAborted();
      job.pauseIssue = audio.pauseIssue;
      if (audio.pauseIssue) throw new NarrationFragmentError("local", audio.pauseIssue.message);
      const file = await stageNarrationAudio(folder, audio.path, audio.source?.extension ?? "wav");
      active.signal.throwIfAborted();
      await rm(jobLocation(variant, job.id), { recursive: true, force: true });
      return { file, duration: audio.duration, takes: audio.takes };
    } catch (error) {
      await recordJobFailure(variant, active, error);
      throw error;
    }
  });
}
