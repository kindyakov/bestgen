import { setTimeout as delay } from "node:timers/promises";
import { NarrationFragmentError, unknownSpeechOutcome } from "./narration-fragment-error";
import type { NarrationFragment, NarrationFragmentPlan } from "./narration-fragment-plan";
import {
  inspectFragment,
  prepareFragmentAttempt,
  type FragmentAudio,
  type FragmentStore,
} from "./narration-fragment-store";
import { assembleFragmentAudio } from "./narration-fragment-wave";
import { scheduleNarrationRequest, slowNarrationProvider } from "./narration-provider-queue";
import type { SpeechAudio } from "./speech-adapters";

export { NarrationFragmentError } from "./narration-fragment-error";
export { planNarrationFragments } from "./narration-fragment-plan";
export type {
  NarrationFragment,
  NarrationFragmentPlan,
  NarrationPronunciation,
} from "./narration-fragment-plan";

type FragmentJob = FragmentStore & { jobDirectory: string; plan: NarrationFragmentPlan };
type AssemblyOptions = FragmentJob & {
  readyOnly?: boolean;
  requestedDuration?: number;
  signal?: AbortSignal;
};

export type NarrationFragmentProgress = {
  total: number;
  ready: number;
  unknown: number;
  duration: number;
  stage?: "synthesizing" | "assembling";
};

type RunOptions = FragmentJob & {
  requestedDuration?: number;
  sourceOnly?: boolean;
  signal?: AbortSignal;
  allowUnknownRetry?: boolean;
  synthesize: (fragment: NarrationFragment, signal?: AbortSignal) => Promise<SpeechAudio>;
  onProgress?: (progress: NarrationFragmentProgress) => void;
};

async function inspectJob(options: FragmentJob, recover = false) {
  const { plan } = options;
  const { provider, model, voice, instructions } = plan;
  const snapshot = { provider, model, voice, instructions };
  const statuses = [];
  for (const fragment of plan.fragments) {
    statuses.push({ fragment, ...(await inspectFragment(options, fragment, recover)) });
  }
  return { snapshot, statuses };
}

function progressFor(statuses: { source?: FragmentAudio; unknown: string[] }[]) {
  let ready = 0;
  let unknown = 0;
  let duration = 0;
  for (const status of statuses) {
    if (status.source) {
      ready++;
      duration += status.source.duration;
    } else if (status.unknown.length) {
      unknown++;
    }
  }
  return { total: statuses.length, ready, unknown, duration };
}

export async function inspectNarrationFragments(
  options: FragmentJob,
): Promise<NarrationFragmentProgress> {
  const { statuses } = await inspectJob(options);
  return progressFor(statuses);
}

export async function assembleNarrationFragments(options: AssemblyOptions) {
  const { statuses } = await inspectJob(options, true);
  const sources = statuses.flatMap(({ source }) => (source ? [source] : []));
  if (!options.readyOnly && sources.length !== statuses.length)
    throw new NarrationFragmentError("local", "Сначала завершите синтез всех фрагментов озвучки.");
  return assembleFragmentAudio({ ...options, sources });
}

async function synthesizeFragment(
  options: RunOptions,
  fragment: NarrationFragment,
  snapshot: Awaited<ReturnType<typeof inspectJob>>["snapshot"],
  unknown: string[],
  shouldStop: () => boolean,
): Promise<FragmentAudio | undefined> {
  const { signal, synthesize } = options;
  const { provider } = snapshot;
  for (let index = 0; index < 3; index++) {
    if (shouldStop()) return;
    let rateError: NarrationFragmentError | undefined;
    const source = await scheduleNarrationRequest(provider, signal, async () => {
      if (shouldStop()) return;
      const attempt = await prepareFragmentAttempt(options, fragment, snapshot, unknown);
      if (shouldStop()) return;
      signal?.throwIfAborted();
      await attempt.update("sending");
      // Cancellation before this call is known locally. A process exit between
      // the durable sending mark and dispatch has an indeterminate outcome.
      if (shouldStop() || signal?.aborted) {
        await attempt.update("rejected");
        signal?.throwIfAborted();
        return;
      }
      let audio: SpeechAudio;
      try {
        audio = await synthesize(fragment, signal);
      } catch (error) {
        const failure = error instanceof NarrationFragmentError ? error : unknownSpeechOutcome();
        if (failure.kind === "unknown" || failure.kind === "local") throw failure;
        if (failure.kind === "rate_limit") {
          rateError = failure;
          slowNarrationProvider(provider, Math.max(1000 * 2 ** index, failure.retryAfterMs));
        }
        await attempt.update("rejected");
        if (!rateError) throw failure;
        return;
      }
      // A paid response is saved even if the author cancels as it arrives.
      return attempt.save(audio);
    });
    if (source || !rateError) return source;
    if (index === 2) throw rateError;
    // The provider queue enforces Retry-After across editor and chat. Yield so
    // other work and cancellation can run before queuing the next attempt.
    await delay(0, undefined, { signal });
  }
}

export async function runNarrationFragments(options: RunOptions) {
  const { signal, onProgress, allowUnknownRetry } = options;
  const { snapshot, statuses } = await inspectJob(options, true);
  const pending = statuses.filter(
    ({ source, unknown }) => !source && (!unknown.length || allowUnknownRetry),
  );
  let cursor = 0;
  let failed = false;
  function report(stage: NarrationFragmentProgress["stage"]) {
    onProgress?.({ ...progressFor(statuses), stage });
  }
  report("synthesizing");
  async function worker() {
    try {
      while (!failed) {
        signal?.throwIfAborted();
        const next = pending[cursor++];
        if (!next) return;
        const source = await synthesizeFragment(
          options,
          next.fragment,
          snapshot,
          next.unknown,
          () => failed,
        );
        if (!source) return;
        next.source = source;
        next.unknown = [];
        report("synthesizing");
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  }
  const workers = await Promise.allSettled([worker(), worker()]);
  signal?.throwIfAborted();
  const failure = workers.find((result) => result.status === "rejected");
  if (failure) {
    const reason: unknown = failure.reason;
    if (reason instanceof NarrationFragmentError) throw reason;
    throw new NarrationFragmentError(
      "local",
      "Не удалось записать результат или журнал озвучки. Проверьте доступ к папке варианта и свободное место перед продолжением.",
    );
  }
  if (statuses.some(({ source, unknown }) => !source && unknown.length))
    throw unknownSpeechOutcome();
  report("assembling");
  return assembleFragmentAudio({
    ...options,
    sources: statuses.flatMap(({ source }) => (source ? [source] : [])),
  });
}
