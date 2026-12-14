import { createHash } from "node:crypto";
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { desktopPorts } from "./desktop-ports";
import { writeDesktopNsisTemplate } from "./desktop-nsis";

const root = fileURLToPath(new URL("../", import.meta.url));
const release = join(root, "release");
const tauri = join(root, "apps/desktop/src-tauri");
const config = await Bun.file(join(tauri, "tauri.conf.json")).json();
const updates = config.app.security.capabilities.filter(
  (item: { identifier: string }) => item.identifier === "studio-updates",
);
if (
  updates.length !== 1 ||
  updates[0].remote?.urls?.length !== 1 ||
  updates[0].remote.urls[0] !== `http://127.0.0.1:${desktopPorts.studio}`
) {
  throw new Error("The Tauri update capability must match the desktop Studio origin.");
}
const stagePrefix = "bestgen-desktop-";
const env: NodeJS.ProcessEnv = {
  ...process.env,
  BESTGEN_API_PORT: desktopPorts.api,
  NEXT_TELEMETRY_DISABLED: "1",
};
const workspaces = [
  "apps/server",
  "apps/studio",
  "packages/child-env",
  "packages/hyperframes",
  "packages/interactive-chat",
  "packages/logging",
  "packages/workerdeck",
];
const ffmpegVersion = "9.1";
const ffmpegSha256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd";

if (process.platform !== "win32" || process.arch !== "x64") {
  throw new Error("Установщик Bestgen собирается на Windows x64.");
}

const keepStage = process.argv.includes("--stage-only");
const fixture = process.argv[2] === "--update-fixture";
const signing = keepStage || fixture ? undefined : await windowsSigning();

async function windowsSigning() {
  const tool = env.BESTGEN_WINDOWS_SIGNTOOL;
  const dlib = env.BESTGEN_WINDOWS_SIGNING_DLIB;
  const metadata = env.BESTGEN_WINDOWS_SIGNING_METADATA;
  const thumbprint = env.BESTGEN_WINDOWS_CERTIFICATE_THUMBPRINT?.trim();
  if (tool || dlib || metadata) {
    if (!tool || !dlib || !metadata || thumbprint) {
      throw new Error(
        "Укажите либо полную конфигурацию Artifact Signing, либо отпечаток сертификата.",
      );
    }
    for (const path of [tool, dlib, metadata]) {
      if (!(await Bun.file(path).exists())) {
        throw new Error(`Отсутствует файл конфигурации подписи Windows: ${path}`);
      }
    }
    return {
      signCommand: {
        cmd: resolve(tool),
        args: [
          "sign",
          "/fd",
          "SHA256",
          "/tr",
          "http://timestamp.acs.microsoft.com",
          "/td",
          "SHA256",
          "/d",
          "Bestgen",
          "/dlib",
          resolve(dlib),
          "/dmdf",
          resolve(metadata),
          "%1",
        ],
      },
    };
  }
  if (thumbprint) {
    if (!/^[\da-f]{40}$/i.test(thumbprint)) {
      throw new Error("Ожидался отпечаток сертификата Windows из 40 шестнадцатеричных символов.");
    }
    return {
      certificateThumbprint: thumbprint,
      digestAlgorithm: "sha256",
      timestampUrl: "http://timestamp.digicert.com",
      tsp: true,
    };
  }
  if (env.BESTGEN_REQUIRE_WINDOWS_SIGNATURE === "1") {
    throw new Error("Для релизной сборки Bestgen требуется настроить подпись Windows.");
  }
}

async function run(args: [string, ...string[]], cwd: string, commandEnv = env) {
  const child = Bun.spawn(args, { cwd, env: commandEnv, stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${basename(args[0])} завершился с кодом ${code}.`);
}

async function copyTo(source: string, target: string) {
  await mkdir(dirname(target), { recursive: true });
  await cp(source, target, { recursive: true, dereference: true });
}

async function sha256(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
  return hash.digest("hex");
}

async function removeBuildStage(stage: string) {
  const cleanup = await realpath(stage);
  if (
    dirname(cleanup).toLowerCase() !== (await realpath(tmpdir())).toLowerCase() ||
    !basename(cleanup).startsWith(stagePrefix)
  ) {
    throw new Error(`Неожиданный путь каталога сборки: ${cleanup}`);
  }
  await rm(cleanup, { recursive: true, force: true, maxRetries: 3 });
}

async function prepareWorkspace(destination: string, production: boolean) {
  const manifest = await Bun.file(join(root, "package.json")).json();
  const patches = Object.values<string>(manifest.patchedDependencies ?? {});
  const files = [
    "package.json",
    "bun.lock",
    ...patches,
    "bunfig.toml",
    "tsconfig.base.json",
    "apps/studio/next.config.ts",
    "apps/studio/tsconfig.json",
    "apps/studio/public",
    ...(!production ? ["scripts/build.ts"] : []),
    ...workspaces.map((workspace) => `${workspace}/package.json`),
    ...workspaces
      .filter((workspace) => !production || workspace.startsWith("packages/"))
      .map((workspace) => `${workspace}/src`),
  ];
  for (const file of files) await copyTo(join(root, file), join(destination, file));
  const install: [string, ...string[]] = [
    process.execPath,
    "install",
    "--frozen-lockfile",
    production ? "--linker=hoisted" : "--linker=isolated",
    fixture ? "--backend=hardlink" : "--backend=copyfile",
  ];
  if (production) install.push("--production");
  await run(install, destination);
}

async function prepareFfmpeg(runtime: string, assets: string, stage: string) {
  const name = `ffmpeg-${ffmpegVersion}-essentials_build`;
  const archive = join(assets, `${name}.zip`);
  async function verified(path: string) {
    const file = Bun.file(path);
    return (await file.exists()) && (await sha256(path)) === ffmpegSha256;
  }
  if (!(await verified(archive))) {
    const response = await fetch(
      `https://github.com/GyanD/codexffmpeg/releases/download/${ffmpegVersion}/${name}.zip`,
      { signal: AbortSignal.timeout(180_000) },
    );
    if (!response.ok) throw new Error(`Не удалось загрузить FFmpeg. HTTP ${response.status}.`);
    const download = `${archive}.${crypto.randomUUID()}.download`;
    try {
      await Bun.write(download, response);
      if (!(await verified(download))) throw new Error("Контрольная сумма FFmpeg не совпала.");
      await rename(download, archive);
    } finally {
      await unlink(download).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }
  const extraction = await mkdtemp(join(stage, "ffmpeg-"));
  await run(["tar.exe", "-xf", archive, "-C", extraction], root);
  const source = join(extraction, name);
  for (const file of ["bin/ffmpeg.exe", "bin/ffprobe.exe", "LICENSE", "README.txt"]) {
    await copyTo(join(source, file), join(runtime, "ffmpeg", file));
  }
}

async function prepareChrome(runtime: string, assets: string) {
  const require = createRequire(join(runtime, "packages/hyperframes/package.json"));
  const cli = join(dirname(require.resolve("hyperframes/package.json")), "bin/hyperframes.mjs");
  const browserEnv: NodeJS.ProcessEnv = {
    ...env,
    HYPERFRAMES_CACHE_DIR: join(assets, "hyperframes"),
    HYPERFRAMES_NO_TELEMETRY: "1",
  };
  delete browserEnv.HYPERFRAMES_BROWSER_PATH;
  async function browserPath() {
    const child = Bun.spawn([process.execPath, cli, "browser", "path"], {
      cwd: runtime,
      env: browserEnv,
      stderr: "inherit",
      stdout: "pipe",
    });
    const path = (await new Response(child.stdout).text()).trim();
    return (await child.exited) === 0 &&
      basename(path).toLowerCase() === "chrome-headless-shell.exe"
      ? path
      : undefined;
  }
  let path = await browserPath();
  if (!path) {
    await run([process.execPath, cli, "browser", "ensure", "--force"], runtime, browserEnv);
    path = await browserPath();
  }
  if (!path) throw new Error("HyperFrames не подготовил Chrome Headless Shell.");
  await copyTo(dirname(path), join(runtime, "chrome"));
}

async function materializeWorkspaces(runtime: string) {
  for (const workspace of workspaces) {
    const source = join(runtime, workspace);
    const manifest = await Bun.file(join(source, "package.json")).json();
    const link = join(runtime, "node_modules", manifest.name);
    if (!(await lstat(link)).isSymbolicLink()) continue;
    await unlink(link);
    await copyTo(source, link);
  }
}

async function omitAgentExecutables(runtime: string) {
  const dependencies = join(await realpath(runtime), "node_modules");
  if ((await lstat(dependencies)).isSymbolicLink()) {
    throw new Error(`Неожиданный путь каталога зависимостей: ${dependencies}`);
  }
  for (const name of [
    "@openai/codex",
    "@openai/codex-win32-x64",
    "@anthropic-ai/claude-agent-sdk-win32-x64",
  ]) {
    const path = join(dependencies, name);
    const resolved = await realpath(path).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!resolved) continue;
    if (resolved.toLowerCase() !== path.toLowerCase()) {
      throw new Error(`Неожиданный путь зависимости ${name}: ${resolved}`);
    }
    await rm(path, { recursive: true });
  }
  for (const name of ["codex.exe", "codex.bunx", "codex.cmd", "codex.ps1", "codex"]) {
    await unlink(join(dependencies, ".bin", name)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

await mkdir(release, { recursive: true });
const assets = join(release, "desktop-assets");
await mkdir(assets, { recursive: true });
// Isolated Bun dependencies can exceed the Windows path limit under a nested checkout.
const stage = await mkdtemp(join(tmpdir(), stagePrefix));
try {
  const build = join(stage, "build");
  const runtime = join(stage, "runtime");
  process.stdout.write(`Подготовка пакета Bestgen: ${stage}\n`);
  await prepareWorkspace(build, false);
  await run([process.execPath, "run", "build"], build);
  await prepareWorkspace(runtime, true);
  await omitAgentExecutables(runtime);
  await materializeWorkspaces(runtime);
  await copyTo(join(build, "apps/server/dist"), join(runtime, "apps/server/dist"));
  const next = join(build, "apps/studio/.next");
  await cp(next, join(runtime, "apps/studio/.next"), {
    recursive: true,
    filter: (path) => path !== join(next, "cache"),
  });
  for (const file of ["scripts/start.ts", "scripts/desktop-ports.ts"]) {
    await copyTo(join(root, file), join(runtime, file));
  }
  await copyFile(process.execPath, join(runtime, "bun.exe"));
  if (fixture) {
    // Reuse only the large media tools. All application code and dependencies come from this checkout.
    const [, , , archive, output] = process.argv;
    if (!archive || !output) throw new Error("Missing test runtime paths.");
    await run(["tar.exe", "-xf", archive, "-C", runtime, "./chrome", "./ffmpeg"], root);
    await run(["tar.exe", "-czf", output, "-C", runtime, "."], root);
  } else {
    await prepareFfmpeg(runtime, assets, stage);
    await prepareChrome(runtime, assets);
  }
  const stageEnv = {
    ...env,
    BESTGEN_FFMPEG_DIR: join(runtime, "ffmpeg/bin"),
    HYPERFRAMES_BROWSER_PATH: join(runtime, "chrome/chrome-headless-shell.exe"),
    BESTGEN_STATE_DIR: join(stage, "smoke-state"),
    BESTGEN_CODEX_PATH: join(stage, "missing-codex.exe"),
    BESTGEN_CLAUDE_PATH: join(stage, "missing-claude.exe"),
    BESTGEN_EXPECT_MISSING_AGENTS: "1",
  };
  await run(
    [join(runtime, "bun.exe"), "scripts/start.ts", "--desktop", "--smoke"],
    runtime,
    stageEnv,
  );

  // Bun creates these hard links during the smoke run and recreates them on the installed machine.
  const bunShims = join(runtime, "bun-node");
  for (const name of ["bun.exe", "node.exe"]) {
    await unlink(join(bunShims, name)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  await rmdir(bunShims).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });

  if (!keepStage && !fixture) {
    const version = process.env.BESTGEN_DESKTOP_VERSION ?? "0.1.0";
    const repository = process.env.GITHUB_REPOSITORY ?? "kindyakov/bestgen";
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error("Ожидалась версия сборки в формате SemVer.");
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
      throw new Error("Ожидалось имя GitHub-репозитория в формате owner/repo.");
    }
    const runtimeName = "Bestgen-windows-x64-runtime.tar.gz";
    const packedRuntime = join(stage, runtimeName);
    await run(["tar.exe", "-czf", packedRuntime, "-C", runtime, "."], root);
    const runtimeUrl = `https://github.com/${repository}/releases/download/${encodeURIComponent(`v${version}`)}/${runtimeName}`;
    const runtimeSha256 = await sha256(packedRuntime);
    const hooks = join(stage, "installer-hooks.nsh");
    await Bun.write(
      hooks,
      [
        `!define BESTGEN_RUNTIME_URL "${runtimeUrl}"`,
        `!define BESTGEN_RUNTIME_SHA256 "${runtimeSha256}"`,
        `!define BESTGEN_RUNTIME_BYTES ${Bun.file(packedRuntime).size}`,
        `!define BESTGEN_DOWNLOAD_SCRIPT "${join(tauri, "download-runtime.ps1").replaceAll("$", () => "$$")}"`,
        await Bun.file(join(tauri, "installer-hooks.nsh")).text(),
      ].join("\n"),
    );
    const config = join(stage, "tauri.json");
    await Bun.write(
      config,
      JSON.stringify({
        version,
        bundle: {
          windows: {
            ...signing,
            nsis: { installerHooks: hooks, template: await writeDesktopNsisTemplate(stage) },
          },
        },
      }),
    );
    const target = join(stage, "target");
    await run(
      [
        process.execPath,
        "x",
        "--package",
        "@tauri-apps/cli@2.13.0",
        "tauri",
        "build",
        "--ci",
        "--target",
        "x86_64-pc-windows-msvc",
        "--config",
        resolve(config),
        "--",
        "--locked",
      ],
      dirname(tauri),
      { ...env, CARGO_TARGET_DIR: target },
    );
    const binaries = join(target, "x86_64-pc-windows-msvc/release");
    const bundles = join(binaries, "bundle/nsis");
    const [installer, ...otherInstallers] = new Bun.Glob("*.exe").scanSync(bundles);
    if (!installer || otherInstallers.length)
      throw new Error("Ожидался один NSIS-установщик Bestgen.");
    if (signing) {
      for (const file of [join(binaries, "bestgen.exe"), join(bundles, installer)]) {
        await run(
          [
            "pwsh.exe",
            "-NoProfile",
            "-File",
            join(root, "scripts/verify-windows-signature.ps1"),
            file,
          ],
          root,
        );
      }
    }
    const output = join(release, "Bestgen-windows-x64-setup.exe");
    await copyFile(join(bundles, installer), output);
    await Bun.write(`${output}.sha256`, `${await sha256(output)}  ${basename(output)}\n`);
    await copyFile(packedRuntime, join(release, runtimeName));
    process.stdout.write(`Установщик Bestgen: ${output}\n`);
  }
} finally {
  if (!keepStage) {
    await removeBuildStage(stage).catch((error) => {
      process.stderr.write(`Не удалось удалить временный каталог сборки. ${String(error)}\n`);
      process.exitCode = 1;
    });
  }
}
