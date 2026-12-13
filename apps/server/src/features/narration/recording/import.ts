import { withNarration } from "@bestgen/hyperframes/editing";
import { projectPath, writeProjectFile } from "../../projects/project-files";
import { digest } from "../../../infrastructure/digests";
import { narrationRecordingLimit } from "../persistence/pending";
import { narrationRecording } from "../providers/settings/variant";
import { publishCompositionAudio, readComposition } from "./publication";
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
  await publishCompositionAudio(
    folder,
    source,
    withNarration(
      source,
      filename,
      duration,
      undefined,
      narrationRecording(filename, recordedDuration),
    ),
  );
}
