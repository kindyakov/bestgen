import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { audioDuration } from "../apps/server/src/features/narration/audio/duration";
import { prepareNarrationWave } from "../apps/server/src/features/narration/audio/wave";
import { renderEnvironment } from "../packages/hyperframes/src/render";

let directory: string;
const original = { ...process.env };

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "bestgen-child-process-env-"));
  const source = join(directory, "fixture.ts");
  await writeFile(
    source,
    `
    import { basename, join } from "node:path";
    const executable = basename(process.execPath).replace(/\\.exe$/i, "");
    const args = process.argv.slice(2);
    const identity = args.includes("sandbox") ? "sandbox" : args[0] === "login"
      ? "login" : args[0] === "-version" ? executable + "-preflight" : executable;
    await Bun.write(join(process.env.BESTGEN_TEST_CAPTURE!, identity + ".json"), JSON.stringify({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      ROUTERAI_API_KEY: process.env.ROUTERAI_API_KEY,
      POLZA_API_KEY: process.env.POLZA_API_KEY,
      sentinel: process.env.BESTGEN_TEST_SENTINEL,
      executable,
      args,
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
  await copyFile(executable, join(directory, process.platform === "win32" ? "codex.exe" : "codex"));
  process.env.BESTGEN_TEST_CAPTURE = directory;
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

async function expectSafeCapture(
  identity: string,
  executable: string,
  args: string[] | ReturnType<typeof expect.arrayContaining>,
) {
  expect(await Bun.file(join(directory, identity + ".json")).json()).toEqual({
    sentinel: "present",
    executable,
    args,
  });
}

test("ffprobe does not inherit narration keys", async () => {
  expect(await audioDuration("test.wav")).toBe(1);
  await expectSafeCapture("ffprobe", "ffprobe", expect.arrayContaining(["test.wav"]));
});

test("ffmpeg used for narration does not inherit narration keys", async () => {
  await prepareNarrationWave(new Uint8Array([0, 0]));
  await expectSafeCapture("ffmpeg", "ffmpeg", expect.arrayContaining(["pipe:1", "s16le"]));
});

test("render media preflight does not inherit narration keys", async () => {
  const env = await renderEnvironment();
  expect(env.GEMINI_API_KEY).toBeUndefined();
  expect(env.ROUTERAI_API_KEY).toBeUndefined();
  expect(env.POLZA_API_KEY).toBeUndefined();
  await expectSafeCapture("ffprobe-preflight", "ffprobe", ["-version"]);
  await expectSafeCapture("ffmpeg-preflight", "ffmpeg", ["-version"]);
});

test("the CLI login check does not inherit narration keys", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "--eval",
      `import { chatAgentIssue } from "./packages/workerdeck/src/agent-cli";
       const issue = await chatAgentIssue("codex");
       if (issue) throw new Error(issue);`,
    ],
    {
      cwd: join(import.meta.dir, ".."),
      env: {
        ...process.env,
        BESTGEN_USE_INSTALLED_AGENTS: "1",
        BESTGEN_CODEX_PATH: join(directory, process.platform === "win32" ? "codex.exe" : "codex"),
      },
      stdout: "ignore",
      stderr: "pipe",
      windowsHide: true,
    },
  );
  const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect({ exit, stderr }).toEqual({ exit: 0, stderr: "" });
  await expectSafeCapture("login", "codex", ["login", "status"]);
});

test.skipIf(process.platform !== "win32")(
  "the Codex sandbox probe does not inherit narration keys",
  async () => {
    const { configureWindowsCodexWorkspace } =
      await import("../packages/workerdeck/src/codex-sandbox");
    await configureWindowsCodexWorkspace(directory, join(directory, "codex.exe"));
    await expectSafeCapture("sandbox", "codex", expect.arrayContaining(["sandbox", "cmd.exe"]));
  },
);

test("the render process does not inherit narration keys", async () => {
  const source = join(directory, "packages/hyperframes/src");
  const logging = join(directory, "node_modules/@bestgen/logging");
  const hyperframes = join(directory, "node_modules/hyperframes");
  await Promise.all(
    [source, logging, join(hyperframes, "bin"), join(hyperframes, "dist")].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  );
  await copyFile(
    join(import.meta.dir, "../packages/hyperframes/src/render.ts"),
    join(source, "render.ts"),
  );
  await cp(
    join(import.meta.dir, "../packages/child-env"),
    join(directory, "node_modules/@bestgen/child-env"),
    { recursive: true },
  );
  await writeFile(
    join(logging, "package.json"),
    '{"name":"@bestgen/logging","main":"index.js","type":"module"}',
  );
  await writeFile(join(logging, "index.js"), "export const logger = () => ({warn(){}});");
  await writeFile(join(hyperframes, "package.json"), '{"name":"hyperframes","type":"module"}');
  const capture = `
    import { join } from "node:path";
    const folder = process.env.BESTGEN_TEST_CAPTURE;
    await Bun.write(join(folder, identity + ".json"), JSON.stringify({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY, ROUTERAI_API_KEY: process.env.ROUTERAI_API_KEY,
      POLZA_API_KEY: process.env.POLZA_API_KEY, sentinel: process.env.BESTGEN_TEST_SENTINEL,
      executable: identity, args
    }));
  `;
  await writeFile(
    join(hyperframes, "bin/hyperframes.mjs"),
    `const identity = "render"; const args = process.argv.slice(2); ${capture}`,
  );
  await writeFile(
    join(hyperframes, "dist/chunk-HAAHSSKH.js"),
    `
    const identity = "discovery"; const args = process.argv.slice(2);
    ${capture}
    export function findFfBinary(name) {
      return join(folder, name + (process.platform === "win32" ? ".exe" : ""));
    }`,
  );
  await writeFile(join(directory, ".env.local"), "GEMINI_API_KEY=fixture-render-dotenv");
  const { renderMp4 } = await import(pathToFileURL(join(source, "render.ts")).href);
  const ffmpegDirectory = process.env.BESTGEN_FFMPEG_DIR;
  delete process.env.BESTGEN_FFMPEG_DIR;
  try {
    await renderMp4(directory, join(directory, "out.mp4"));
    await expectSafeCapture("discovery", "discovery", ["ffprobe", "ffmpeg"]);
    await expectSafeCapture("render", "render", [
      "render",
      directory,
      "--format",
      "mp4",
      "--output",
      join(directory, "out.mp4"),
    ]);
  } finally {
    process.env.BESTGEN_FFMPEG_DIR = ffmpegDirectory;
  }
});
