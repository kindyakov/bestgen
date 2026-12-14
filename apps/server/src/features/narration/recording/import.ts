import { readBriefField } from "../../video-brief/brief.service";
import { estimateCaptions } from "../timing/captions";
import { hasLessonPlayer, narrationCueEvents } from "@bestgen/hyperframes/editing";
import { readSpeechWords } from "../timing/word-cache";
import { resolveSpeechCues } from "../timing/cues";
import { projectPath, writeProjectFile } from "../../projects/project-files";
import { digest } from "../../../infrastructure/digests";
import { narrationRecordingLimit } from "../persistence/pending";
import { narrationRecording } from "../providers/settings/variant";
import { publishCompositionAudio, readComposition, withNarration } from "./publication";
import { audioDuration } from "../audio/duration";

async function writeAudio(folder: string, bytes: Uint8Array, extension: "wav" | "mp3") {
  if (!bytes.length || bytes.length > narrationRecordingLimit)
    throw new Error("Выберите непустой WAV или MP3 размером до 50 МБ.");
  const filename = `assets/narration/${digest(bytes)}.${extension}`;
  if (
    !(await Bun.file(projectPath(folder, filename)).exists()) &&
    !(await writeProjectFile(folder, filename, bytes))
  )
    throw new Error("Файл записи уже сохраняется.");
  return filename;
}

export async function attachNarration(
  folder: string,
  bytes: Uint8Array,
  extension: "wav" | "mp3",
  requestedDuration?: number,
) {
  const source = await readComposition(folder);
  const filename = await writeAudio(folder, bytes, extension);
  const recordedDuration = await audioDuration(projectPath(folder, filename));
  const duration = requestedDuration ?? recordedDuration;
  const lesson = hasLessonPlayer(source);
  const words = lesson ? await readSpeechWords(projectPath(folder, filename)) : undefined;
  await publishCompositionAudio(
    folder,
    source,
    await withNarration(
      folder,
      source,
      filename,
      duration,
      words
        ? { words, cueStarts: resolveSpeechCues(narrationCueEvents(source), words, duration) }
        : lesson
          ? {
              words: estimateCaptions(
                (await readBriefField(folder, "narration")).text,
                recordedDuration,
              ),
            }
          : undefined,
      narrationRecording(filename, recordedDuration),
    ),
  );
}
