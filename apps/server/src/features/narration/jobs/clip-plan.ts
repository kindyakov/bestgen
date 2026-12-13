import {
  planNarrationFragments,
  type NarrationFragment,
  type NarrationFragmentPlan,
} from "../fragments/plan";
import { firstUnchangedFragment, narrationScript } from "../fragments/script";
import { inspectNarrationFragments } from "../fragments/synthesis";
import { fragmentOptions } from "../persistence/jobs";
import { savedNarrationTakes, type FragmentStore } from "../persistence/takes";
import type { NarrationLock } from "../persistence/variant";

async function savedClipBoundaries(
  store: FragmentStore,
  text: string,
  plan: NarrationFragmentPlan,
) {
  const takes = (await savedNarrationTakes(store)).filter(
    (take) =>
      take.planningText &&
      !take.dialogue &&
      take.provider === plan.provider &&
      take.model === plan.model &&
      take.voice === plan.voice &&
      take.instructions === plan.instructions &&
      take.instructionField === plan.instructionField,
  );
  const paths = new Map<number, { previous: number; fragment: NarrationFragment } | undefined>([
    [0, undefined],
  ]);
  for (const [offset] of paths) {
    const remaining = text.slice(offset);
    if (!remaining.trim()) {
      const fragments: NarrationFragment[] = [];
      for (let step = paths.get(offset); step; step = paths.get(step.previous))
        fragments.push(step.fragment);
      return fragments.reverse();
    }
    const start = offset + remaining.length - remaining.trimStart().length;
    for (const { planningText, reference, synthesisText, takeKey } of takes) {
      const span = firstUnchangedFragment(text, planningText!, start);
      if (span?.start !== start || (span.end < text.length && !/\s/u.test(text[span.end]!)))
        continue;
      if (paths.has(span.end)) continue;
      paths.set(span.end, {
        previous: offset,
        fragment: {
          id: reference.fragmentId,
          takeKey,
          text: planningText!,
          synthesisText,
          pronunciation: [],
        },
      });
    }
  }
}

export async function planNarrationClip(
  variant: string,
  lock: NarrationLock,
  input: Parameters<typeof planNarrationFragments>[0],
) {
  const script = narrationScript(input.text.trim().replace(/\r\n?/g, "\n"));
  if (!script.text.trim()) return planNarrationFragments(input);
  const plainPlan = planNarrationFragments({ ...input, text: script.text });
  const progressFor = (plan: NarrationFragmentPlan) =>
    inspectNarrationFragments(
      fragmentOptions(variant, { id: lock.variantId, variantId: lock.variantId, plan }),
    );
  const plain = await progressFor(plainPlan);
  if (plain.ready || plain.unknown)
    return script.pauses.length
      ? planNarrationFragments({ ...input, previous: plainPlan })
      : plainPlan;

  // Completed clip jobs leave their paid takes in storage. Older clips with
  // pauses keep the original speech boundaries in each take's planning text.
  const fragments = await savedClipBoundaries(lock, script.text, plainPlan);
  if (fragments?.length) {
    const anchored = planNarrationFragments({ ...input, previous: { ...plainPlan, fragments } });
    const { ready, total } = await progressFor(anchored);
    if (ready === total) return anchored;
  }
  return script.pauses.length ? planNarrationFragments(input) : plainPlan;
}
