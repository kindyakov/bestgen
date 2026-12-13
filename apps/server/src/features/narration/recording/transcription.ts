import { narrationMedia } from "@bestgen/hyperframes/editing";
import { readBriefField } from "../../video-brief/brief.service";
import { publishedNarrationParts, publishedNarrationWords } from "./job-timing";
import { loadPendingNarration, savedNarrationPath } from "../persistence/pending";
import { narrationScript, spokenNarrationText } from "../fragments/script";
import { narrationDiscrepancies } from "../timing/discrepancies";
import { readSpeechWords, recognizeSpeechWords, storeSpeechWords } from "../timing/word-cache";
import { speechProvider } from "../providers/settings/studio";
import { requireNarrationLock } from "../persistence/variant";
import { recordingSpeechSelection, variantSpeechProvider } from "../providers/settings/variant";
import { readComposition } from "./publication";

async function narrationForTranscription(folder: string, variant: string) {
  const composition = await readComposition(folder);
  const pending = await loadPendingNarration(variant, composition);
  const active = narrationMedia(composition);
  const source =
    active && /^assets\/narration\/[\w.-]+\.(wav|mp3)$/i.test(active) ? active : pending?.file;
  const selection = source === active ? recordingSpeechSelection(composition) : pending?.settings;
  const settings = selection
    ? await speechProvider(selection.provider, selection)
    : await variantSpeechProvider(folder);
  return {
    pending,
    source,
    settings,
    composition,
    selectedPending: source === active ? null : pending,
  };
}

export async function pendingNarration(folder: string, variant = folder) {
  const { pending, source, settings, composition, selectedPending } =
    await narrationForTranscription(folder, variant);
  const path =
    source &&
    (await savedNarrationPath(selectedPending ? variant : folder, source).catch(() => undefined));
  const canTranscribe = Boolean(settings.token && path);
  return {
    pending: pending && {
      file: pending.file,
      duration: pending.duration,
      message: pending.message,
      jobId: pending.jobId,
    },
    canTranscribe,
    hasTranscript: Boolean(
      path &&
      ((await readSpeechWords(path)) ??
        (await publishedNarrationWords(variant, composition, false, undefined, selectedPending))),
    ),
    source,
  };
}

export async function transcribeNarration(
  folder: string,
  mode: "text" | "words",
  allowRecognition: boolean,
  signal: AbortSignal,
  variant = folder,
) {
  const { unlock } = requireNarrationLock(variant);
  try {
    const { source, settings, composition, selectedPending } = await narrationForTranscription(
      folder,
      variant,
    );
    if (!source) throw new Error("Сначала создайте или импортируйте озвучку.");
    const path = await savedNarrationPath(selectedPending ? variant : folder, source);
    let words = await readSpeechWords(path);
    if (!words) {
      const assembled = await publishedNarrationWords(
        variant,
        composition,
        allowRecognition,
        signal,
        selectedPending,
      );
      if (assembled) {
        words = await storeSpeechWords(path, assembled);
      } else {
        if (!allowRecognition) throw new Error("Распознавание записи может расходовать квоту.");
        const { token, adapter } = settings;
        if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
        words = await recognizeSpeechWords(path, (audio) =>
          adapter.transcribe({
            audio,
            extension: /\.mp3$/i.test(path) ? "mp3" : "wav",
            token,
            fetcher: fetch,
            signal,
          }),
        );
      }
    }
    const text = words.map(({ word }) => word).join(" ");
    if (mode === "text") return { text };
    const parts = (await publishedNarrationParts(variant, composition)) ?? [
      {
        text: spokenNarrationText(
          narrationScript((await readBriefField(folder, "narration")).text).text,
        ),
      },
    ];
    return { text, words, discrepancies: narrationDiscrepancies(parts, words) };
  } finally {
    unlock();
  }
}
