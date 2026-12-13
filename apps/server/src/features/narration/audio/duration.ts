import { childEnvironment } from "@bestgen/child-env";
import { join } from "node:path";

export async function audioDuration(path: string) {
  const ffprobe = process.env.BESTGEN_FFMPEG_DIR
    ? join(process.env.BESTGEN_FFMPEG_DIR, process.platform === "win32" ? "ffprobe.exe" : "ffprobe")
    : "ffprobe";
  const child = Bun.spawn(
    [
      ffprobe,
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=codec_type:format=duration",
      "-of",
      "json",
      path,
    ],
    { env: childEnvironment(), stdout: "pipe", stderr: "ignore" },
  );
  const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  if (code) throw new Error("Запись не распознана как аудио.");
  const probe = JSON.parse(output);
  const duration = Number(probe.format?.duration);
  if (!probe.streams?.length || !Number.isFinite(duration) || duration <= 0)
    throw new Error("Не удалось определить длительность аудиозаписи.");
  return duration;
}
