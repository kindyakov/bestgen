import { z } from "@hono/zod-openapi";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeProjectFile } from "../../projects/project-files";
import { narrationDialogueSnapshot } from "../fragments/dialogue-contract";
import type { NarrationFragment, NarrationFragmentPlan } from "../fragments/plan";
import { savedNarrationTakes, type SavedNarrationTake } from "../persistence/takes";
import { narrationId, narrationState } from "../persistence/variant";
import { narrationSelection } from "../providers/settings/studio";
export const narrationFragmentId = z.hash("sha256");
export const narrationTakeReference = z.object({
  fragmentId: narrationFragmentId,
  id: narrationId,
});
export const narrationFragmentSelection = z.object({ take: narrationId });
export const narrationTakeInput = z
  .object({ mode: z.enum(["reuse", "new"]), originalTake: narrationId.optional() })
  .openapi("NarrationTakeInput");
export const narrationTakeOutput = narrationSelection
  .extend({
    id: narrationId,
    text: z.string(),
    duration: z.number().positive(),
    createdAt: z.iso.datetime(),
    compatible: z.boolean(),
    settingsMatch: z.boolean(),
    extension: z.enum(["wav", "mp3"]),
    dialogue: narrationDialogueSnapshot.optional(),
  })
  .openapi("NarrationTake");
export const narrationFragmentsOutput = z
  .object({
    fragments: z.array(
      z.object({
        id: narrationFragmentId,
        text: z.string(),
        synthesisText: z.string(),
        status: z.enum(["ready", "changed", "missing"]),
        activeTake: narrationId.optional(),
        start: z.number().nonnegative().optional(),
        end: z.number().nonnegative().optional(),
        duration: z.number().positive().optional(),
        takes: z.array(narrationTakeOutput),
      }),
    ),
  })
  .openapi("NarrationFragments");

export const narrationSelectionsPath = ".bestgen-narration/selections.json";
const selections = z.record(narrationFragmentId, narrationTakeReference);

export function parseNarrationSelections(contents: string) {
  return selections.parse(JSON.parse(contents));
}

async function loadSelections(folder: string): Promise<z.infer<typeof selections>> {
  const state = narrationState(folder, false);
  if (!state) return {};
  const file = join(folder, narrationSelectionsPath);
  const info = await lstat(file, { throwIfNoEntry: false });
  if (!info) return {};
  if (!info.isFile()) throw new Error("Список выбранных дублей недоступен.");
  return parseNarrationSelections(await readFile(file, "utf8"));
}

async function saveSelections(folder: string, value: z.infer<typeof selections>) {
  if (
    !(await writeProjectFile(
      folder,
      narrationSelectionsPath,
      JSON.stringify(value),
      undefined,
      true,
    ))
  )
    throw new Error("Не удалось сохранить выбранный дубль.");
}

export async function copyNarrationSelections(source: string, destination: string) {
  const value = await loadSelections(source);
  if (Object.keys(value).length) await saveSelections(destination, value);
}

export async function withSelectedTakes(
  folder: string,
  plan: NarrationFragmentPlan,
  published?: NarrationFragmentPlan,
) {
  const selections = await loadSelections(folder);
  const active = new Map(published?.fragments.map(({ id, selectedTake }) => [id, selectedTake]));
  return {
    ...plan,
    fragments: plan.fragments.map((fragment) => ({
      ...fragment,
      selectedTake: selections[fragment.id] ?? active.get(fragment.id),
    })),
  };
}

function originalText(fragment: NarrationFragment) {
  return fragment.planningText ?? fragment.text;
}

export async function takeCatalogue(
  folder: string,
  variantId: string | undefined,
  plan: NarrationFragmentPlan,
  previous?: NarrationFragmentPlan,
) {
  if (!variantId) return plan.fragments.map(() => []);
  const store = { ...narrationState(folder, false)!, variantId };
  const takes = await savedNarrationTakes(store);
  const currentCounts = new Map<string, number>();
  const byId = new Map(previous?.fragments.map((fragment) => [fragment.id, fragment]));
  const byText = new Map<string, NarrationFragment[]>();
  for (const fragment of plan.fragments) {
    const text = originalText(fragment);
    currentCounts.set(text, (currentCounts.get(text) ?? 0) + 1);
  }
  for (const fragment of previous?.fragments ?? []) {
    const text = originalText(fragment);
    const matching = byText.get(text);
    if (matching) matching.push(fragment);
    else byText.set(text, [fragment]);
  }
  return plan.fragments.map((fragment, index) => {
    const text = originalText(fragment);
    const unique = currentCounts.get(text) === 1;
    const sameText = byText.get(text);
    const positional =
      previous?.fragments.length === plan.fragments.length ? previous.fragments[index] : undefined;
    const prior =
      byId.get(fragment.id) ?? (unique && sameText?.length === 1 ? sameText[0] : positional);
    return takes.filter(
      ({ reference, text: saved, audio }) =>
        reference.fragmentId === fragment.id ||
        reference.fragmentId === prior?.id ||
        audio.take.id === fragment.selectedTake?.id ||
        (unique && (saved === text || saved === fragment.text)),
    );
  });
}

export function requireFragment(plan: NarrationFragmentPlan, id: string) {
  const index = plan.fragments.findIndex((fragment) => fragment.id === id);
  const fragment = plan.fragments[index];
  if (!fragment) throw new Error("Фрагмент изменился. Обновите список фрагментов.");
  return { index, fragment };
}

export function requireTake(takes: SavedNarrationTake[], id: string) {
  const take = takes.find(({ reference }) => reference.id === id);
  if (!take) throw new Error("Дубль этого фрагмента не найден.");
  return take;
}

export function takeView(
  take: SavedNarrationTake,
  fragment: NarrationFragment,
  plan: NarrationFragmentPlan,
) {
  const { reference, provider, model, voice, instructions, text, createdAt, audio, dialogue } =
    take;
  return {
    id: reference.id,
    provider,
    model,
    voice,
    instructions,
    text,
    createdAt,
    duration: audio.duration,
    extension: audio.extension,
    dialogue,
    compatible: matchingTakeText(take, fragment),
    settingsMatch:
      !dialogue &&
      plan.provider === provider &&
      plan.model === model &&
      plan.voice === voice &&
      (plan.instructions ?? "") === (instructions ?? ""),
  };
}

export function matchingTakeText(take: SavedNarrationTake, fragment: NarrationFragment) {
  return (
    take.synthesisText === fragment.synthesisText &&
    (!take.dialogue || take.text === originalText(fragment))
  );
}

export async function selectNarrationTake(
  folder: string,
  fragment: NarrationFragment,
  take: SavedNarrationTake,
) {
  requireMatchingTakeText(take, fragment);
  const selections = await loadSelections(folder);
  selections[fragment.id] = take.reference;
  await saveSelections(folder, selections);
}

export function requireMatchingTakeText(take: SavedNarrationTake, fragment: NarrationFragment) {
  if (!matchingTakeText(take, fragment))
    throw new Error("Дубль содержит другой текст или произношение.");
}
