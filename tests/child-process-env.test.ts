import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { audioDuration } from "../apps/server/src/features/narration/narration.service";
import { prepareNarrationWave } from "../apps/server/src/features/narration/narration-wave";
import { renderEnvironment } from "../packages/hyperframes/src/render";

let directory: string;
let capture: string;
const original = { ...process.env };

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "bestgen-child-process-env-"));
  capture = join(directory, "capture.json");
  const source = join(directory, "fixture.ts");
  await writeFile(
    source,
    `
    await Bun.write(process.env.BESTGEN_TEST_CAPTURE!, JSON.stringify({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      ROUTERAI_API_KEY: process.env.ROUTERAI_API_KEY,
      POLZA_API_KEY: process.env.POLZA_API_KEY,
      sentinel: process.env.BESTGEN_TEST_SENTINEL
    }));
    if (process.argv.includes("sandbox")) {
      console.log("BESTGEN_MXC_OK");
    } else if (process.argv.includes("-version")) {
      console.log((process.execPath.toLowerCase().includes("ffprobe") ? "ffprobe" : "ffmpeg") + " version test");
    } else if (process.execPath.toLowerCase().includes("ffprobe")) {
      console.log(JSON.stringify({ streams: [{}], format: { duration: 1 } }));
    } else {
      process.stdout.write(new Uint8Array([0, 0, 0, 0]));
    }
  `,
  );
  const executable = join(directory, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  const build = Bun.spawn(
    [
      process.execPath,
      "build",
      "--compile",
      "--no-compile-autoload-dotenv",
      "--compile-executable-path",
      process.execPath,
      "--outfile",
      executable,
      source,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  const errors = await new Response(build.stderr).text();
  if (await build.exited) throw new Error(errors);
  await copyFile(
    executable,
    join(directory, process.platform === "win32" ? "ffprobe.exe" : "ffprobe"),
  );
  process.env.BESTGEN_TEST_CAPTURE = capture;
  process.env.BESTGEN_TEST_SENTINEL = "present";
  process.env.BESTGEN_FFMPEG_DIR = directory;
  process.env.GEMINI_API_KEY = "test-g";
  process.env.ROUTERAI_API_KEY = "test-r";
  process.env.POLZA_API_KEY = "test-p";
}, 30000);

afterAll(async () => {
  for (const key of [
    "BESTGEN_TEST_CAPTURE",
    "BESTGEN_TEST_SENTINEL",
    "BESTGEN_FFMPEG_DIR",
    "GEMINI_API_KEY",
    "ROUTERAI_API_KEY",
    "POLZA_API_KEY",
  ]) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function expectSafeCapture() {
  expect(await Bun.file(capture).json()).toEqual({ sentinel: "present" });
}

test("ffprobe does not inherit narration keys", async () => {
  expect(await audioDuration("test.wav")).toBe(1);
  await expectSafeCapture();
});

test("ffmpeg used for narration does not inherit narration keys", async () => {
  await prepareNarrationWave(new Uint8Array([0, 0]));
  await expectSafeCapture();
});

test("render media preflight does not inherit narration keys", async () => {
  const env = await renderEnvironment();
  expect(env.GEMINI_API_KEY).toBeUndefined();
  expect(env.ROUTERAI_API_KEY).toBeUndefined();
  expect(env.POLZA_API_KEY).toBeUndefined();
  await expectSafeCapture();
});

test("the CLI login check does not inherit narration keys", async () => {
  process.env.BESTGEN_USE_INSTALLED_AGENTS = "1";
  process.env.BESTGEN_CODEX_PATH = join(
    directory,
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  const { chatAgentIssue } = await import("../packages/workerdeck/src/agent-cli");
  expect(await chatAgentIssue("codex")).toBeUndefined();
  await expectSafeCapture();
});

test.skipIf(process.platform !== "win32")(
  "the Codex sandbox probe does not inherit narration keys",
  async () => {
    const { configureWindowsCodexWorkspace } =
      await import("../packages/workerdeck/src/codex-sandbox");
    await configureWindowsCodexWorkspace(directory, join(directory, "ffmpeg.exe"));
    await expectSafeCapture();
  },
);

test("the render process does not inherit narration keys", async () => {
  const source = join(directory, "packages/hyperframes/src");
  const scripts = join(directory, "scripts");
  const logging = join(directory, "node_modules/@bestgen/logging");
  const hyperframes = join(directory, "node_modules/hyperframes");
  await Promise.all(
    [source, scripts, logging, join(hyperframes, "bin")].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  );
  await copyFile(
    join(import.meta.dir, "../packages/hyperframes/src/render.ts"),
    join(source, "render.ts"),
  );
  for (const file of ["child-env.ts", "narration-env.json"]) {
    await copyFile(join(import.meta.dir, "../scripts", file), join(scripts, file));
  }
  await writeFile(
    join(logging, "package.json"),
    '{"name":"@bestgen/logging","main":"index.js","type":"module"}',
  );
  await writeFile(join(logging, "index.js"), "export const logger = () => ({warn(){}});");
  await writeFile(join(hyperframes, "package.json"), '{"name":"hyperframes","type":"module"}');
  await writeFile(
    join(hyperframes, "bin/hyperframes.mjs"),
    `
    await Bun.write(process.env.BESTGEN_TEST_CAPTURE, JSON.stringify({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY, ROUTERAI_API_KEY: process.env.ROUTERAI_API_KEY,
      POLZA_API_KEY: process.env.POLZA_API_KEY, sentinel: process.env.BESTGEN_TEST_SENTINEL
    }));
  `,
  );
  const { renderMp4 } = await import(pathToFileURL(join(source, "render.ts")).href);
  await renderMp4(directory, join(directory, "out.mp4"));
  await expectSafeCapture();
});
