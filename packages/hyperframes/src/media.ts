import { BufferSource, Input, MP3, WAVE } from "mediabunny";

export async function speechAudioInfo(bytes: Uint8Array) {
  using input = new Input({ source: new BufferSource(bytes), formats: [MP3, WAVE] });
  if (!(await input.canRead())) throw new Error("Провайдер вернул нераспознанную аудиозапись.");
  const format = await input.getFormat();
  const duration = await input.computeDuration();
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("Провайдер вернул запись без звуковых кадров.");
  const extension = format === WAVE ? "wav" : "mp3";
  return { extension, duration } as const;
}
