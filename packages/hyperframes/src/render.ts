import { childEnvironment } from "@bestgen/child-env";
import { execFile } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify, stripVTControlCharacters } from "node:util";

const cli = join(
  dirname(fileURLToPath(import.meta.resolve("hyperframes/package.json"))),
  "bin",
  "hyperframes.mjs",
);
const log = logger("hyperframes");

export async function resolveRenderBrowser() {
  const env = {
    ...childEnvironment(),
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
  };
  for (const command of ["path", "ensure", "path"] as const) {
    const processResult = Bun.spawn([process.execPath, "--no-env-file", cli, "browser", command], {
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

export async function renderEnvironment(base = process.env, cwd = process.cwd()) {
  const ffmpegDir = base.BESTGEN_FFMPEG_DIR;
  const env: NodeJS.ProcessEnv = {
    ...childEnvironment(base),
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
  };
  const exec = promisify(execFile);
  const names = ["ffprobe", "ffmpeg"] as const;
  for (const name of names) {
    const key = `HYPERFRAMES_${name.toUpperCase()}_PATH`;
    const configured = ffmpegDir
      ? join(ffmpegDir, name + (process.platform === "win32" ? ".exe" : ""))
      : env[key]?.trim();
    if (configured) env[key] = resolve(configured);
  }
  // HyperFrames 0.10.42 keeps the CLI's media lookup in this chunk. Run it in
  // the render directory with the render environment and the same trust rules.
  const implicit = names.filter((name) => !env[`HYPERFRAMES_${name.toUpperCase()}_PATH`]?.trim());
  if (implicit.length) {
    const resolver = pathToFileURL(join(dirname(cli), "../dist/chunk-HAAHSSKH.js")).href;
    const { stdout } = await exec(
      process.execPath,
      [
        "--no-env-file",
        "-e",
        "const {findFfBinary} = await import(process.argv[1]); process.stdout.write(JSON.stringify(process.argv.slice(2).map(name => findFfBinary(name))));",
        resolver,
        ...implicit,
      ],
      { cwd, env, windowsHide: true, timeout: 10000 },
    );
    const paths: (string | null)[] = JSON.parse(stdout);
    for (const [index, name] of implicit.entries()) {
      const path = paths[index];
      if (path) env[`HYPERFRAMES_${name.toUpperCase()}_PATH`] = path;
    }
  }
  for (const name of names) {
    const key = `HYPERFRAMES_${name.toUpperCase()}_PATH`;
    const executable = name + (process.platform === "win32" ? ".exe" : "");
    const path = env[key]?.trim();
    if (!path)
      throw new Error(`Для экспорта требуется ${executable}. Проверьте PATH или задайте ${key}.`);
    try {
      const { stdout } = await exec(path, ["-version"], {
        env,
        windowsHide: true,
        timeout: 10000,
      });
      if (!stdout.toLowerCase().startsWith(name + " version "))
        throw new Error("Неожиданный ответ на -version");
    } catch (error) {
      throw new Error(
        `Не удалось запустить ${name} по пути "${path}". ${(error as Error).message}`,
        { cause: error },
      );
    }
    env[key] = path;
  }
  return env;
}

export async function renderMp4(projectFolder: string, output: string) {
  const env = await renderEnvironment(process.env, projectFolder);
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      cli,
      "render",
      projectFolder,
      "--format",
      "mp4",
      "--output",
      output,
    ],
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
