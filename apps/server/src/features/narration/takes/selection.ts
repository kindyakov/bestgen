import { randomUUID } from "node:crypto";
import { withProjectFileMutation } from "../../projects/file-transaction";
import { inspectFragment, type FragmentTakeAudio } from "../persistence/takes";
import { readNarrationVariantId, requireNarrationLock } from "../persistence/variant";
import {
  requireFragment,
  requireTake,
  selectNarrationTake,
  takeCatalogue,
  takeView,
} from "./catalogue";
import { fragmentOptions } from "../persistence/jobs";
import { readInputs } from "../jobs/input";

export async function fragmentInputs(folder: string, allowEmpty = false, variant = folder) {
  return readInputs(folder, variant, {}, randomUUID(), allowEmpty, folder);
}

export async function listNarrationFragments(folder: string, variant = folder) {
  const { plan, previous, published } = await fragmentInputs(folder, true, variant);
  const variantId = readNarrationVariantId(variant);
  const catalogue = await takeCatalogue(variant, variantId, plan, previous);
  const store = variantId && fragmentOptions(variant, { id: variantId, variantId, plan });
  const activeTakes: (FragmentTakeAudio | undefined)[] = [];
  for (const fragment of plan.fragments) {
    activeTakes.push(store ? (await inspectFragment(store, fragment, false)).source : undefined);
  }
  const publishedIntervals =
    published?.plan.hash === plan.hash &&
    published.plan.fragments.length === plan.fragments.length &&
    published.plan.fragments.every(
      (fragment, index) =>
        fragment.id === plan.fragments[index]?.id &&
        fragment.selectedTake?.id === activeTakes[index]?.take.id,
    )
      ? published.assembled?.intervals
      : undefined;
  let position = 0;
  let contiguous = true;
  const fragments = [];
  for (const [index, fragment] of plan.fragments.entries()) {
    const takes = catalogue[index]!.map((take) => takeView(take, fragment, plan));
    const active = activeTakes[index];
    const recorded = publishedIntervals?.[String(index)];
    const duration = active?.duration;
    const start = recorded?.start ?? (duration && contiguous ? position : undefined);
    const end = recorded?.end ?? (start !== undefined && duration ? start + duration : undefined);
    if (end === undefined) contiguous = false;
    else position = end;
    const status = active
      ? ("ready" as const)
      : takes.length
        ? ("changed" as const)
        : ("missing" as const);
    fragments.push({
      id: fragment.id,
      text: fragment.text,
      synthesisText: fragment.synthesisText,
      status,
      duration,
      start,
      end,
      activeTake: active?.take.id,
      takes,
    });
  }
  return { fragments };
}

async function fragmentTake(folder: string, fragmentId: string, takeId: string, variant = folder) {
  const { plan, previous } = await fragmentInputs(folder, false, variant);
  const { index, fragment } = requireFragment(plan, fragmentId);
  const catalogue = await takeCatalogue(variant, readNarrationVariantId(variant), plan, previous);
  return { fragment, take: requireTake(catalogue[index]!, takeId) };
}

export async function narrationTakeAudio(folder: string, fragmentId: string, takeId: string) {
  const { take } = await fragmentTake(folder, fragmentId, takeId);
  return Bun.file(take.audio.path, {
    type: take.audio.extension === "wav" ? "audio/wav" : "audio/mpeg",
  });
}

export async function chooseNarrationTake(
  folder: string,
  fragmentId: string,
  takeId: string,
  variant = folder,
) {
  const lock = requireNarrationLock(variant);
  try {
    await withProjectFileMutation(folder, async () => {
      const { fragment, take } = await fragmentTake(folder, fragmentId, takeId, variant);
      await selectNarrationTake(folder, fragment, take);
    });
    return await listNarrationFragments(folder, variant);
  } finally {
    lock.unlock();
  }
}
