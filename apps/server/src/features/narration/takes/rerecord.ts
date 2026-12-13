import { randomUUID } from "node:crypto";
import { z } from "@hono/zod-openapi";
import { inspectNarrationFragments } from "../fragments/synthesis";
import { planNarrationFragments } from "../fragments/plan";
import { digest } from "../../../infrastructure/digests";
import {
  requireNarrationLock,
  trackNarrationStorage,
  type NarrationLock,
} from "../persistence/variant";
import {
  matchingTakeText,
  requireFragment,
  requireTake,
  takeCatalogue,
  type narrationTakeInput,
} from "./catalogue";
import { speechModelFor, speechProvider } from "../providers/settings/studio";
import { ensureSynthesisAvailable } from "../providers/synthesis";
import type { StoredJob } from "../persistence/job-record";
import { fragmentOptions, saveJob } from "../persistence/jobs";
import { jobView } from "../jobs/view";
import { runJob, launchJob } from "../jobs/execution";
import { fragmentInputs } from "./selection";

type TakeInput = z.infer<typeof narrationTakeInput>;

async function prepareNarrationTake(
  folder: string,
  variant: string,
  lock: NarrationLock,
  fragmentId: string,
  { mode, originalTake }: TakeInput,
) {
  const input = await fragmentInputs(folder, false, variant);
  const { fragment, index } = requireFragment(input.plan, fragmentId);
  const id = randomUUID();
  const catalogue = originalTake
    ? await takeCatalogue(variant, lock.variantId, input.plan, input.previous)
    : undefined;
  const original = originalTake ? requireTake(catalogue![index]!, originalTake) : undefined;
  const selection = original
    ? {
        provider: original.provider,
        model: original.model,
        voice: original.voice,
        instructions: original.instructions,
      }
    : input.selection;
  const settings = original ? await speechProvider(selection.provider, selection) : input.settings;
  const capabilities = speechModelFor(settings)?.capabilities;
  const dialogue = original?.dialogue;
  if (dialogue && !matchingTakeText(original, fragment))
    throw new Error("Дубль диалога содержит другой текст или произношение.");
  const planned =
    original && !dialogue
      ? planNarrationFragments({
          ...selection,
          instructionField: original.instructionField,
          audioTags: capabilities?.audioTags,
          maxTextLength: capabilities?.maxTextLength,
          pronunciation: input.pronunciation,
          text: fragment.text,
        })
      : dialogue
        ? {
            ...selection,
            hash: original.reference.fragmentId,
            fragments: [{ ...fragment, dialogue }],
          }
        : input.plan;
  if (original && !dialogue && planned.fragments.length !== 1)
    throw new Error("Текст фрагмента превышает предел выбранной модели.");
  const target = original ? planned.fragments[0]! : fragment;
  const matchesOriginal = original?.synthesisText === target.synthesisText;
  const storeId = matchesOriginal ? original.reference.fragmentId : target.id;
  const selectedTake =
    mode === "new" ? undefined : matchesOriginal ? original.reference : target.selectedTake;
  const plan = {
    ...planned,
    fragments: [
      {
        ...target,
        id: storeId,
        takeKey: mode === "new" ? digest(storeId + id) : target.takeKey,
        selectedTake,
        pauses: undefined,
      },
    ],
  };
  const progress = await inspectNarrationFragments(
    fragmentOptions(variant, {
      id,
      variantId: lock.variantId,
      plan,
    }),
  );
  if (!progress.ready) ensureSynthesisAvailable(settings);
  const job: StoredJob = {
    id,
    kind: "clip",
    fragment: fragmentId,
    variantId: lock.variantId,
    status: "queued",
    createdAt: new Date().toISOString(),
    selection,
    plan,
    textVersion: input.version,
    sourceDigest: digest(input.source),
  };
  trackNarrationStorage(lock);
  await saveJob(variant, job);
  return job;
}

export async function startNarrationTake(folder: string, fragmentId: string, input: TakeInput) {
  const lock = requireNarrationLock(folder);
  try {
    return launchJob(
      folder,
      await prepareNarrationTake(folder, folder, lock, fragmentId, input),
      lock,
    );
  } catch (error) {
    lock.unlock();
    throw error;
  }
}

export async function createDraftNarrationTake(
  folder: string,
  variant: string,
  fragmentId: string,
  input: TakeInput,
  signal: AbortSignal,
) {
  const lock = requireNarrationLock(variant);
  try {
    const job = await prepareNarrationTake(folder, variant, lock, fragmentId, input);
    await runJob(variant, job, { signal });
    return {
      job: jobView(job),
      take: job.plan.fragments[0]?.selectedTake?.id,
    };
  } finally {
    lock.unlock();
  }
}
