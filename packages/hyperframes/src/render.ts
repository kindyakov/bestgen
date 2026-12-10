import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const cli = join(
  dirname(fileURLToPath(import.meta.resolve("hyperframes/package.json"))),
  "bin",
  "hyperframes.mjs",
);
const log = logger("hyperframes");

export async function resolveRenderBrowser() {
  const env = {
    ...process.env,
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
  };
  for (const command of ["path", "ensure", "path"] as const) {
    const processResult = Bun.spawn([process.execPath, cli, "browser", command], {
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    });
    const path = (await new Response(processResult.stdout).text()).trim();
    if ((await processResult.exited) === 0 && command === "path" && (await Bun.file(path).exists()))
      return path;
  }
  throw new Error("Не удалось подготовить Chromium для предпросмотра.");
}

export async function renderMp4(projectFolder: string, output: string) {
  const ffmpegDir = process.env.BESTGEN_FFMPEG_DIR;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
  };
  delete env.ROUTERAI_API_KEY;
  delete env.POLZA_API_KEY;
  if (ffmpegDir) {
    const extension = process.platform === "win32" ? ".exe" : "";
    env.HYPERFRAMES_FFMPEG_PATH = join(ffmpegDir, `ffmpeg${extension}`);
    env.HYPERFRAMES_FFPROBE_PATH = join(ffmpegDir, `ffprobe${extension}`);
  }
  const child = Bun.spawn(
    [process.execPath, cli, "render", projectFolder, "--format", "mp4", "--output", output],
    {
      cwd: projectFolder,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env,
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    lastOutput(child.stdout),
    lastOutput(child.stderr),
  ]);
  if (code) {
    log.warn({ exitCode: code, signal: child.signalCode }, "render.process_failed");
    throw new Error(stripVTControlCharacters(stderr + stdout).trim() || `HyperFrames: ${code}`);
  }
}

async function lastOutput(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let tail = "";
  for (;;) {
    const next = await reader.read();
    if (next.done) return tail + decoder.decode();
    tail = (tail + decoder.decode(next.value, { stream: true })).slice(-6000);
  }
}
import { logger } from "@bestgen/logging";
