import { createHash } from "node:crypto";
import type { InteractiveSnapshot } from "@bestgen/interactive-chat/message";
import { voiceSnapshotKey, type VoiceSample } from "@bestgen/interactive-chat/voice";
import {
  readSavedNarrationSample,
  savedNarrationSamples,
} from "../../../narration/providers/sample";
import { writeProjectFile } from "../../../projects/project-files";

const sampleLimit = 8 * 1024 * 1024;
export const interactiveAudioTypes = { wav: "audio/wav", mp3: "audio/mpeg" } as const;

export async function listInteractiveVoiceSamples() {
  return (await savedNarrationSamples()).map(({ id, provider, model, voice }) => ({
    sample: id,
    provider,
    model,
    voice,
  }));
}

export async function captureVoiceSamples(
  directory: string,
  samples: VoiceSample[],
  previous?: Record<string, InteractiveSnapshot>,
) {
  const snapshots: Record<string, InteractiveSnapshot> = {};
  for (const voice of samples) {
    const key = voiceSnapshotKey(voice);
    const captured = previous?.[key];
    if (captured && "mediaId" in captured && captured.kind === "audio") {
      snapshots[key] = captured;
      continue;
    }
    snapshots[key] = { unavailable: true };
    const saved = await readSavedNarrationSample(voice.sample);
    if (
      !saved ||
      saved.provider !== voice.provider ||
      saved.model !== voice.model ||
      saved.voice !== voice.voice ||
      saved.audioBase64.length > Math.ceil(sampleLimit / 3) * 4
    )
      continue;
    const bytes = Buffer.from(saved.audioBase64, "base64");
    const extension = saved.audioMime === "audio/wav" ? "wav" : "mp3";
    if (!bytes.length || bytes.length > sampleLimit) continue;
    const mediaId = `${createHash("sha256").update(bytes).digest("hex")}.${extension}`;
    if (!(await writeProjectFile(directory, `interactive-media/${mediaId}`, bytes)))
      throw new Error("Не удалось сохранить образец голоса.");
    snapshots[key] = { mediaId, kind: "audio" };
  }
  return snapshots;
}
