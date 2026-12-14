import { join } from "node:path";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";

export const voiceSamples = [
  {
    sample: "a".repeat(64),
    title: "Тёплый голос",
    provider: "gemini",
    model: "fixture-tts",
    voice: "Puck",
  },
  {
    sample: "b".repeat(64),
    title: "Спокойный голос",
    provider: "routerai",
    model: "fixture-tts",
    voice: "Puck",
  },
  {
    sample: "c".repeat(64),
    title: "Недоступный голос",
    provider: "polza",
    model: "fixture-tts",
    voice: "echo",
  },
] as const;

export const voiceCard = `<a2ui>
surface("voice_samples")
$/choice = ""
$/comment = ""
root = Card(child=Column(children=[
  Badge(label="Образцы голосов"),
  ${voiceSamples
    .map(
      (voice) =>
        `Audio(${Object.entries(voice)
          .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
          .join(", ")})`,
    )
    .join(",\n  ")},
  RadioGroup(label="Голос диктора", options=[
    ${voiceSamples.map(({ title, sample }) => `{label: "${title}", value: "${sample}"}`).join(",\n    ")}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  IconButton(label="Отправить голос", icon="send", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранным голосом."))
]))
</a2ui>`;

export async function saveVoiceSamples(state: string) {
  for (const [index, { sample, provider, model, voice }] of voiceSamples.slice(0, 2).entries()) {
    const pcm = new Int16Array(48_000);
    for (let frame = 0; frame < pcm.length; frame++)
      pcm[frame] = Math.sin((frame * Math.PI * 2 * (330 + 110 * index)) / 24_000) * 2048;
    const audio = wrapNarrationPcm(new Uint8Array(pcm.buffer)).bytes;
    await Bun.write(
      join(state, "narration-samples", sample + ".json"),
      JSON.stringify({
        provider,
        model,
        voice,
        text: "Тестовый образец",
        audioBase64: Buffer.from(audio).toString("base64"),
        audioMime: "audio/wav",
      }),
    );
  }
}
