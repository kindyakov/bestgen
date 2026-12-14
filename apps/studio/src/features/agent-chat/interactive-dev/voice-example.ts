import { voiceSnapshotKey } from "@bestgen/interactive-chat/voice";
import type { InteractiveResources } from "../interactive/surface-interaction";

const demoSamples = [
  {
    sample: "1".repeat(64),
    title: "Низкий тон",
    provider: "demo",
    model: "test-audio",
    voice: "low",
  },
  {
    sample: "2".repeat(64),
    title: "Высокий тон",
    provider: "demo",
    model: "test-audio",
    voice: "high",
  },
  {
    sample: "3".repeat(64),
    title: "Третий образец",
    provider: "demo",
    model: "test-audio",
    voice: "missing",
  },
];

export const voiceExample = {
  name: "Прослушивание и выбор голоса",
  components: ["Audio", "IconButton", "Badge"],
  source: `<a2ui>
surface("demo_voices")
$/choice = ""
$/comment = ""
root = Card(child=Column(children=[
  Badge(label="Демонстрационные тоны", tone="neutral"),
  ${demoSamples
    .map(
      ({ sample, title, provider, model, voice }) =>
        `Audio(sample="${sample}", title="${title}", provider="${provider}", model="${model}", voice="${voice}")`,
    )
    .join(",\n  ")},
  RadioGroup(label="Голос диктора", options=[
    ${demoSamples.map(({ sample, title }) => `{label: "${title}", value: "${sample}"}`).join(",\n    ")}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  IconButton(label="Отправить голос", icon="send", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранным голосом."))
]))
</a2ui>`,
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

export const voiceDemoAnswer = { choice: demoSamples[0]!.sample, comment: "" };

export const voiceDemoMedia: InteractiveResources["media"] = {
  [voiceSnapshotKey(demoSamples[0]!)]: demoTone(220),
  [voiceSnapshotKey(demoSamples[1]!)]: demoTone(440),
};
