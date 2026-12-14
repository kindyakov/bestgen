import { voiceExampleSamples, voiceExampleSource } from "@bestgen/interactive-chat/examples/voice";
import { voiceSnapshotKey } from "@bestgen/interactive-chat/voice";
import type { InteractiveResources } from "../interactive/surface/surface-interaction";

export const voiceExample = {
  name: "Прослушивание и выбор голоса",
  components: ["Audio", "IconButton", "Badge"],
  source: voiceExampleSource,
};

function demoTone(frequency: number) {
  const rate = 8000;
  const buffer = new ArrayBuffer(44 + rate * 2);
  const header = new DataView(buffer);
  header.setUint32(0, 0x52494646);
  header.setUint32(4, buffer.byteLength - 8, true);
  header.setUint32(8, 0x57415645);
  header.setUint32(12, 0x666d7420);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461);
  header.setUint32(40, rate * 2, true);
  for (let frame = 0; frame < rate; frame++) {
    const fade = Math.min(1, frame / 120, (rate - frame) / 120);
    const pcm = Math.sin((frame * 2 * Math.PI * frequency) / rate) * fade * 2048;
    header.setInt16(44 + frame * 2, pcm, true);
  }
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...new Uint8Array(buffer)))}`;
}

export const voiceDemoAnswer = { choice: voiceExampleSamples[0]!.sample, comment: "" };

export const voiceDemoMedia: InteractiveResources["media"] = {
  [voiceSnapshotKey(voiceExampleSamples[0]!)]: demoTone(220),
  [voiceSnapshotKey(voiceExampleSamples[1]!)]: demoTone(440),
};
