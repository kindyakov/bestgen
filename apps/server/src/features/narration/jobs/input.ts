import { randomUUID } from "node:crypto";
import { readBriefField } from "../../video-brief/brief.service";
import { inspectNarrationFragments } from "../fragments/synthesis";
import { planNarrationFragments, type NarrationFragmentPlan } from "../fragments/plan";
import { inspectFragment } from "../persistence/takes";
import { digest } from "../persistence/pending";
import { readComposition, type NarrationDraft } from "../recording/publication";
import { narrationPronunciation } from "../persistence/pronunciation";
import { readNarrationVariantId, trackNarrationStorage } from "../persistence/variant";
import { withSelectedTakes } from "../takes/catalogue";
import { speechModelFor } from "../providers/settings";
import { ensureSynthesisAvailable, synthesisInstructions } from "../providers/synthesis";
import { effectiveSpeechSelection, variantSpeechProvider } from "../providers/variant";
import type { StoredJob } from "../persistence/job-record";
import type { Lock } from "./active";
import type { JobInput } from "./contract";
import { fragmentOptions, loadJob, saveJob, savedJobs, compositionJob } from "../persistence/jobs";

const staleMessage =
  "Текст, настройки озвучки или композиция изменились. Запись сохранена отдельно.";

export class StaleNarration extends Error {
  constructor() {
    super(staleMessage);
  }
}

export async function readInputs(
  folder: string,
  variantFolder: string,
  input: JobInput,
  id: string,
  allowEmpty = false,
  settingsFolder = variantFolder,
) {
  const { text, version } = await readBriefField(folder, "narration");
  if (!text.trim() && !allowEmpty) throw new Error("Сначала сохраните текст диктора.");
  const [settings, source, pronunciation, jobs] = await Promise.all([
    variantSpeechProvider(settingsFolder),
    readComposition(folder),
    narrationPronunciation(settingsFolder),
    savedJobs(variantFolder),
  ]);
  const current = compositionJob(source);
  const published = jobs.find((job) => job.id === current && job.kind !== "clip");
  const previous = published?.plan ?? jobs.find((job) => job.kind !== "clip")?.plan;
  const selection = effectiveSpeechSelection(settings);
  const planned = text.trim()
    ? planNarrationFragments({
        ...selection,
        ...synthesisInstructions(settings),
        audioTags: speechModelFor(settings)?.capabilities.audioTags,
        text,
        pronunciation,
        previous,
        forceNew: input.force ? id : undefined,
      })
    : { ...selection, hash: digest(""), fragments: [] };
  const plan = input.force
    ? planned
    : await withSelectedTakes(settingsFolder, planned, published?.plan);
  return { settings, selection, source, text, version, plan, previous, published, pronunciation };
}

function fingerprint(plan: NarrationFragmentPlan, { duration, speed, force }: JobInput) {
  const choices = force ? [] : plan.fragments.map(({ selectedTake }) => selectedTake?.id);
  return digest(JSON.stringify([plan.hash, duration, speed, Boolean(force), choices]));
}

export async function planNarrationJob(folder: string, input: JobInput, variant = folder) {
  const id = randomUUID();
  const { text, plan } = await readInputs(folder, variant, input, id, false, folder);
  const variantId = readNarrationVariantId(variant);
  const progress =
    variantId &&
    (await inspectNarrationFragments(fragmentOptions(variant, { id, variantId, plan })));
  const readyFragments = (progress && progress.ready) || 0;
  return {
    characters: [...text].length,
    totalFragments: plan.fragments.length,
    readyFragments,
    newFragments: plan.fragments.length - readyFragments,
    fingerprint: fingerprint(plan, input),
  };
}

export async function prepareJob(
  folder: string,
  input: JobInput,
  lock: Lock,
  draft?: NarrationDraft,
  localOnly = false,
) {
  const variant = draft?.variantFolder ?? folder;
  const id = randomUUID();
  const inputs = await readInputs(
    folder,
    variant,
    input,
    id,
    false,
    draft?.workspaceState ? folder : variant,
  );
  if (input.fingerprint && fingerprint(inputs.plan, input) !== input.fingerprint)
    throw new Error("Параметры озвучки изменились. Обновите оценку перед запуском.");
  const job: StoredJob = {
    id,
    variantId: lock.variantId,
    ...(localOnly && { localOnly }),
    status: "queued",
    createdAt: new Date().toISOString(),
    selection: inputs.selection,
    plan: inputs.plan,
    requestedDuration: input.duration,
    speed: input.speed,
    approvedSpeed: input.approvedSpeed,
    sourceDigest: digest(draft?.originalSource ?? inputs.source),
    textVersion: draft?.originalTextVersion ?? inputs.version,
  };
  const progress = await inspectNarrationFragments(fragmentOptions(variant, job));
  if (progress.ready < progress.total) {
    if (localOnly) throw new Error("Сначала завершите синтез всех фрагментов озвучки.");
    ensureSynthesisAvailable(inputs.settings);
  }
  trackNarrationStorage(lock);
  await saveJob(variant, job);
  return job;
}

export function verifyAgainstSnapshot(
  folder: string,
  job: StoredJob,
  snapshotFolder = folder,
  settingsFolder = folder,
) {
  return async () => {
    const { text, version } = await readBriefField(folder, "narration");
    const source = await readComposition(folder);
    if (version !== job.textVersion || digest(source) !== job.sourceDigest)
      throw new StaleNarration();
    const [pronunciation, current] = await Promise.all([
      narrationPronunciation(settingsFolder),
      variantSpeechProvider(settingsFolder),
    ]);
    const snapshotText =
      snapshotFolder === folder ? text : (await readBriefField(snapshotFolder, "narration")).text;
    const selection = effectiveSpeechSelection(current);
    const speech = synthesisInstructions(current);
    if (
      selection.provider === job.selection.provider &&
      selection.model === job.selection.model &&
      selection.voice === job.selection.voice &&
      current.instructions === job.selection.instructions &&
      !speech.instructionField
    ) {
      speech.instructions = job.plan.instructions;
      speech.instructionField = job.plan.instructionField;
    }
    const plan = planNarrationFragments({
      ...selection,
      ...speech,
      audioTags: speechModelFor(current)?.capabilities.audioTags,
      text: snapshotText,
      pronunciation,
      previous: job.plan,
    });
    if (plan.hash !== job.plan.hash) throw new StaleNarration();
    if (job.localOnly && job.assembled) {
      const currentId = compositionJob(source);
      const published = currentId ? await loadJob(folder, currentId) : undefined;
      const selected = await withSelectedTakes(settingsFolder, plan, published?.plan);
      const options = fragmentOptions(folder, job);
      for (const [index, fragment] of selected.fragments.entries()) {
        const { source: take } = await inspectFragment(options, fragment, false);
        if (take?.take.id !== job.plan.fragments[index]?.selectedTake?.id)
          throw new StaleNarration();
      }
    }
  };
}
