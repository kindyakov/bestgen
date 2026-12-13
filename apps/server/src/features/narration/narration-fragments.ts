import { NarrationFragmentError, unknownSpeechOutcome } from "./narration-fragment-error";
import type { NarrationFragment, NarrationFragmentPlan } from "./narration-fragment-plan";
import {
  inspectFragment,
  prepareFragmentAttempt,
  type FragmentAudio,
  type FragmentStore,
  type FragmentTakeAudio,
} from "./narration-fragment-store";
import { assembleFragmentAudio } from "./narration-fragment-wave";
import { locateNarrationPauses, NarrationPauseIssue } from "./narration-pause-timing";
import { scheduleNarrationRequest, slowNarrationProvider } from "./narration-provider-queue";
import type { SpeechAudio, TimedWord } from "./speech-adapters";

export { NarrationFragmentError } from "./narration-fragment-error";
export { planNarrationFragments } from "./narration-fragment-plan";
export type {
  NarrationFragment,
  NarrationFragmentPlan,
  NarrationPronunciation,
} from "./narration-fragment-plan";

type FragmentJob = FragmentStore & { jobDirectory: string; plan: NarrationFragmentPlan };
type LocalAssembly = {
  readyOnly?: boolean;
  requestedDuration?: number;
  speed?: number;
  approvedSpeed?: number;
  signal?: AbortSignal;
  sourceOnly?: boolean;
  recognize?: (
    audio: Uint8Array<ArrayBuffer>,
    extension: FragmentAudio["extension"],
  ) => Promise<TimedWord[]>;
};
type AssemblyOptions = FragmentJob & LocalAssembly;

export type NarrationFragmentProgress = {
  total: number;
  ready: number;
  unknown: number;
  duration: number;
  stage?: "synthesizing" | "assembling";
};

type RunOptions = FragmentJob &
  LocalAssembly & {
    allowUnknownRetry?: boolean;
    synthesize: (fragment: NarrationFragment, signal?: AbortSignal) => Promise<SpeechAudio>;
    onProgress?: (progress: NarrationFragmentProgress) => void;
  };

async function inspectJob(options: FragmentJob, recover = false) {
  const { plan } = options;
  const { provider, model, voice, instructions, instructionField } = plan;
  const snapshot = { provider, model, voice, instructions, instructionField };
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
  const { statuses } = await inspectJob(options, !options.readyOnly);
  return assembleReadyFragments(options, statuses);
}

async function assembleReadyFragments(
  options: LocalAssembly & { jobDirectory: string },
  statuses: { fragment: NarrationFragment; source?: FragmentTakeAudio }[],
) {
  const ready = statuses.flatMap(({ fragment, source }) => (source ? [{ fragment, source }] : []));
  const raw = ready.map(({ source }) => source);
  const takes = ready.map(({ source }) => source.take);
  if (!options.readyOnly && ready.length !== statuses.length)
    throw new NarrationFragmentError("local", "Сначала завершите синтез всех фрагментов озвучки.");
  if (options.readyOnly)
    return {
      ...(await assembleFragmentAudio({ ...options, sources: raw })),
      takes,
      pauseIssue: undefined,
    };
  try {
    const sources = await locateNarrationPauses(ready, options.recognize);
    const sourceOnly = options.sourceOnly && sources.every(({ pauses }) => !pauses?.length);
    return {
      ...(await assembleFragmentAudio({ ...options, sourceOnly, sources })),
      takes,
      pauseIssue: undefined,
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    if (!(error instanceof NarrationPauseIssue)) throw error;
    const audio = await assembleFragmentAudio({
      jobDirectory: options.jobDirectory,
      signal: options.signal,
      sources: raw,
    });
    return {
      ...audio,
      takes,
      pauseIssue: { message: error.message, canRecognize: error.canRecognize },
    };
  }
}

async function synthesizeFragment(
  options: RunOptions,
  fragment: NarrationFragment,
  snapshot: Awaited<ReturnType<typeof inspectJob>>["snapshot"],
  unknown: string[],
  stop: AbortSignal,
): Promise<FragmentTakeAudio | undefined> {
  const { signal, synthesize } = options;
  const { provider } = snapshot;
  const queueSignal = signal ? AbortSignal.any([signal, stop]) : stop;
  for (let index = 0; index < 3; index++) {
    if (stop.aborted) return;
    let rateError: NarrationFragmentError | undefined;
    const source = await scheduleNarrationRequest(provider, queueSignal, async () => {
      if (stop.aborted) return;
      const attempt = await prepareFragmentAttempt(options, fragment, snapshot, unknown);
      if (stop.aborted) return;
      signal?.throwIfAborted();
      await attempt.update("sending");
      // Cancellation before this call is known locally. A process exit between
      // the durable sending mark and dispatch has an indeterminate outcome.
      if (stop.aborted || signal?.aborted) {
        await attempt.update("prepared");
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
  }
}

export async function runNarrationFragments(options: RunOptions) {
  const { signal, onProgress, allowUnknownRetry } = options;
  const { snapshot, statuses } = await inspectJob(options, true);
  const pending = statuses.filter(
    ({ source, unknown }) => !source && (!unknown.length || allowUnknownRetry),
  );
  let cursor = 0;
  const stop = new AbortController();
  function report(stage: NarrationFragmentProgress["stage"]) {
    onProgress?.({ ...progressFor(statuses), stage });
  }
  report("synthesizing");
  async function worker() {
    try {
      while (!stop.signal.aborted) {
        signal?.throwIfAborted();
        const next = pending[cursor++];
        if (!next) return;
        const source = await synthesizeFragment(
          options,
          next.fragment,
          snapshot,
          next.unknown,
          stop.signal,
        );
        if (!source) return;
        next.source = source;
        next.unknown = [];
        report("synthesizing");
      }
    } catch (error) {
      if (!stop.signal.aborted) {
        stop.abort();
        throw error;
      }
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
  return assembleReadyFragments(options, statuses);
}
