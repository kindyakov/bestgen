import { BufferSource, Input, MP3 } from "mediabunny";

export async function mp3Duration(bytes: Uint8Array) {
  using input = new Input({ source: new BufferSource(bytes), formats: [MP3] });
  const duration = await input.computeDuration();
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("Провайдер вернул запись без звуковых кадров.");
  return duration;
}
