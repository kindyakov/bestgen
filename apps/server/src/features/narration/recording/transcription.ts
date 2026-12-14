import { narrationMedia, withLessonWords } from "@bestgen/hyperframes/editing";
import { readBriefField } from "../../video-brief/brief.service";
import {
  publishedNarrationParts,
  publishedNarrationWords,
  recordingRecognitionStatus,
} from "./job-timing";
import { compositionJob } from "../persistence/jobs";
import { unknownRecognitionProvider } from "../timing/take-recognition";
import { loadPendingNarration, savedNarrationPath } from "../persistence/pending";
import { narrationScript, spokenNarrationText } from "../fragments/script";
import { narrationDiscrepancies } from "../timing/discrepancies";
import { speechWords } from "../timing/cues";
import { readSpeechWords, recognizeSpeechWords, storeSpeechWords } from "../timing/word-cache";
import { speechProvider } from "../providers/settings/studio";
import { requireNarrationLock } from "../persistence/variant";
import { recordingSpeechSelection, variantSpeechProvider } from "../providers/settings/variant";
import { readComposition, publishCompositionAudio } from "./publication";

async function narrationForTranscription(folder: string, variant: string) {
  const composition = await readComposition(folder);
  const pending = await loadPendingNarration(variant, composition);
  const active = narrationMedia(composition);
  const source =
    active && /^assets\/narration\/[\w.-]+\.(wav|mp3)$/i.test(active) ? active : pending?.file;
  const selection = source === active ? recordingSpeechSelection(composition) : pending?.settings;
  const jobId = source === active ? compositionJob(composition) : pending?.jobId;
  const settings = jobId
    ? undefined
    : selection || (pending && source !== active)
      ? await speechProvider(selection?.provider ?? "gemini", selection)
      : await variantSpeechProvider(folder);
  return {
    pending,
    source,
    settings,
    composition,
    selectedPending: source === active ? null : pending,
    jobId,
  };
}

export async function pendingNarration(folder: string, variant = folder) {
  const { pending, source, settings, composition, selectedPending, jobId } =
    await narrationForTranscription(folder, variant);
  const path =
    source &&
    (await savedNarrationPath(selectedPending ? variant : folder, source).catch(() => undefined));
  const activeStatus = jobId
    ? await recordingRecognitionStatus(variant, jobId)
    : {
        canTranscribe: Boolean(settings?.token),
        recognitionProviders: settings ? [settings.adapter.name] : undefined,
      };
  const pendingStatus =
    pending &&
    (pending.jobId
      ? pending.jobId === jobId
        ? activeStatus
        : await recordingRecognitionStatus(variant, pending.jobId)
      : {
          recognitionProviders: [
            (await speechProvider(pending.settings?.provider ?? "gemini", pending.settings)).adapter
              .name,
          ],
        });
  return {
    pending: pending && {
      file: pending.file,
      duration: pending.duration,
      message: pending.message,
      jobId: pending.jobId,
      recognitionProviders: pendingStatus?.recognitionProviders,
    },
    canTranscribe: Boolean(path && activeStatus.canTranscribe),
    recognitionProviders: path ? activeStatus.recognitionProviders : undefined,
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
    const { source, settings, composition, selectedPending, pending } =
      await narrationForTranscription(folder, variant);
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
        if (!settings) throw new Error(unknownRecognitionProvider);
        words = await recognizeSpeechWords(path, (audio) =>
          speechWords(audio, fetch, settings, signal, /\.mp3$/i.test(path) ? "mp3" : "wav"),
        );
      }
    }
    const text = words.map(({ word }) => word).join(" ");
    if (mode === "text") return { text };
    if (!pending) {
      const updated = withLessonWords(composition, new Map([[source, words]]));
      if (updated !== composition)
        await publishCompositionAudio(folder, composition, updated, async () =>
          signal.throwIfAborted(),
        );
    }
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
