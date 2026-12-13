import { setTimeout as delay } from "node:timers/promises";
import type { NarrationFragmentPlan } from "./narration-fragment-plan";

type Provider = NarrationFragmentPlan["provider"];
type Queue = {
  active: number;
  pauseUntil: number;
  singleUntil: number;
  changed: EventTarget;
};
const queues = new Map<Provider, Queue>();

function queueFor(provider: Provider) {
  let queue = queues.get(provider);
  if (!queue) {
    queue = { active: 0, pauseUntil: 0, singleUntil: 0, changed: new EventTarget() };
    queues.set(provider, queue);
  }
  return queue;
}

export function slowNarrationProvider(provider: Provider, pauseMs: number) {
  const queue = queueFor(provider);
  queue.pauseUntil = Math.max(queue.pauseUntil, Date.now() + pauseMs);
  queue.singleUntil = Math.max(queue.singleUntil, queue.pauseUntil + 60_000);
  queue.changed.dispatchEvent(new Event("changed"));
}

async function waitForQueue(queue: Queue, ms: number, signal?: AbortSignal) {
  const changed = new AbortController();
  const wake = () => changed.abort();
  queue.changed.addEventListener("changed", wake, { once: true });
  const waitSignal = signal ? AbortSignal.any([signal, changed.signal]) : changed.signal;
  try {
    await delay(ms, undefined, { signal: waitSignal });
  } catch (error) {
    if (!changed.signal.aborted) throw error;
  } finally {
    queue.changed.removeEventListener("changed", wake);
  }
}

export async function scheduleNarrationRequest<T>(
  provider: Provider,
  signal: AbortSignal | undefined,
  operation: () => Promise<T>,
): Promise<T> {
  const queue = queueFor(provider);
  for (;;) {
    signal?.throwIfAborted();
    const now = Date.now();
    const paused = queue.pauseUntil - now;
    const recovering = queue.singleUntil - now;
    if (paused <= 0 && queue.active < (recovering > 0 ? 1 : 2)) break;
    await waitForQueue(
      queue,
      Math.min(60_000, paused > 0 ? paused : recovering > 0 ? recovering : 60_000),
      signal,
    );
  }
  queue.active++;
  try {
    return await operation();
  } finally {
    queue.active--;
    queue.changed.dispatchEvent(new Event("changed"));
  }
}
