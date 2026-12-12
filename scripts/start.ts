import { childEnvironment, narrationEnvironment } from "@bestgen/child-env";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { desktopPorts } from "./desktop-ports";

const root = fileURLToPath(new URL("../", import.meta.url));
const smoke = process.argv.includes("--smoke");
const desktop = process.argv.includes("--desktop");
const apiPort = desktop ? desktopPorts.api : (process.env.BESTGEN_API_PORT ?? "4310");
const studioPort = desktop ? desktopPorts.studio : (process.env.BESTGEN_STUDIO_PORT ?? "3030");
const origin = "http://127.0.0.1:" + studioPort;
const studioFolder = join(root, "apps/studio");
if (desktop) {
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const inherited = process.env[pathKey];
  process.env[pathKey] = [dirname(process.execPath), inherited].filter(Boolean).join(delimiter);
}

if (
  !(await Bun.file(join(root, "apps/server/dist/index.js")).exists()) ||
  !(await Bun.file(join(root, "apps/studio/.next/BUILD_ID")).exists())
) {
  throw new Error("Сборка Bestgen отсутствует. Выполните bun run build.");
}
for (const port of [studioPort, apiPort]) {
  const probe = Bun.listen({
    hostname: "127.0.0.1",
    port: Number(port),
    socket: {
      data(socket) {
        socket.end();
      },
    },
  });
  probe.stop();
}

const children: Bun.Subprocess[] = [];
const stop = () => {
  for (const child of children) child.kill();
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  let credentials = {};
  if (desktop && process.argv.includes("--narration-env-stdin")) {
    try {
      credentials = narrationEnvironment(JSON.parse(await Bun.stdin.text()));
    } catch {
      throw new Error("Не удалось получить параметры подключения озвучки.");
    }
  }
  const apiArgs = ["apps/server/dist/index.js"];
  if (await Bun.file(join(root, "apps/server/.env.local")).exists()) {
    apiArgs.unshift("--env-file=apps/server/.env.local");
  }
  children.push(
    Bun.spawn([process.execPath, ...apiArgs], {
      cwd: root,
      env: {
        ...process.env,
        ...credentials,
        ...(desktop && {
          BESTGEN_WORKERDECK_PORT: desktopPorts.workerDeck,
          BESTGEN_USE_INSTALLED_AGENTS: "1",
        }),
        BESTGEN_API_PORT: apiPort,
        BESTGEN_STUDIO_ORIGIN: origin,
      },
      stdout: "inherit",
      stderr: "inherit",
      windowsHide: desktop,
    }),
  );
  const next = desktop
    ? createRequire(join(studioFolder, "package.json")).resolve("next/dist/bin/next")
    : "next";
  children.push(
    Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "--bun",
        next,
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        studioPort,
      ],
      {
        cwd: studioFolder,
        env: { ...childEnvironment(), BESTGEN_API_PORT: apiPort },
        stdout: "inherit",
        stderr: "inherit",
        windowsHide: desktop,
      },
    ),
  );

  const exited = Promise.race(children.map((child) => child.exited));
  if (smoke || desktop) {
    await Promise.race([
      waitForStudio(),
      exited.then((code) => {
        throw new Error("Процесс Bestgen завершился с кодом " + code + ".");
      }),
    ]);
    if (desktop) process.stdout.write(`BESTGEN_STUDIO_READY ${origin}\n`);
  }
  if (smoke) {
    await Promise.race([
      checkPreview(),
      exited.then((code) => {
        throw new Error("Процесс Bestgen завершился с кодом " + code + ".");
      }),
    ]);
    process.stdout.write("Студия, превью и загрузка файлов через API доступны из сборки.\n");
  } else {
    process.exitCode = await exited;
  }
} finally {
  stop();
  await Promise.all(children.map((child) => child.exited));
}

async function waitForStudio() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const response = await fetch(origin + "/api/bestgen/health", {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok && (await response.json()).status === "ok") {
      const page = await fetch(origin, { signal: AbortSignal.timeout(5_000) });
      if (!page.ok || !(await page.text()).includes("Bestgen")) {
        throw new Error("Студия Bestgen не открылась.");
      }
      return;
    }
    await Bun.sleep(250);
  }
  throw new Error("Студия Bestgen не запустилась за 30 секунд.");
}

async function checkPreview() {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-release-"));
  try {
    if (desktop) {
      const bun = Bun.spawnSync(
        [
          process.execPath,
          "--no-env-file",
          "-e",
          'process.stdout.write(Bun.which("bun.exe") ?? "")',
        ],
        { cwd: folder, env: childEnvironment() },
      );
      if (
        bun.exitCode !== 0 ||
        bun.stdout.toString().toLowerCase() !== process.execPath.toLowerCase()
      ) {
        throw new Error("Bun из комплекта Bestgen недоступен в рабочей папке агента.");
      }
    }
    const result = await fetch(origin + "/api/bestgen/projects/open", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ folder }),
    });
    if (!result.ok) throw new Error("Проект не открылся. HTTP " + result.status + ".");
    const { previewUrl, projectId } = await result.json();
    const preview = await fetch(new URL(previewUrl, origin));
    if (!preview.ok || !(await preview.text()).includes("Начальная композиция")) {
      throw new Error("Превью начальной композиции недоступно.");
    }

    const bytes = new Uint8Array(11 * 1024 * 1024);
    const form = new FormData();
    form.set("file", new File([bytes], "proxy-smoke.png", { type: "image/png" }));
    const uploaded = await fetch(origin + "/api/bestgen/projects/" + projectId + "/images", {
      method: "POST",
      headers: { Origin: origin },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const saved = Bun.file(join(folder, "assets", "proxy-smoke.png"));
    if (!uploaded.ok || !(await saved.exists()) || saved.size !== bytes.byteLength) {
      throw new Error("Загрузка 11 МиБ через студию не прошла. HTTP " + uploaded.status + ".");
    }
    if (desktop && process.env.BESTGEN_EXPECT_MISSING_AGENTS === "1") {
      for (const agent of ["codex", "claude"]) {
        const status = await fetch(`${origin}/api/bestgen/projects/${projectId}/chat/${agent}`, {
          signal: AbortSignal.timeout(10_000),
        });
        const chat = status.ok ? await status.json() : undefined;
        if (chat?.available !== false || !chat?.issue) {
          throw new Error(`Чат не сообщил об отсутствии ${agent}. HTTP ${status.status}.`);
        }
      }
    }
    if (desktop) {
      const revision = await importSmokeNarration(folder, projectId);
      await checkExport(folder, projectId, revision);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function importSmokeNarration(folder: string, projectId: string) {
  const recording = join(folder, "smoke-voice.wav");
  const ffmpeg = join(process.env.BESTGEN_FFMPEG_DIR ?? "", "ffmpeg.exe");
  const generated = Bun.spawnSync(
    [ffmpeg, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", recording],
    { env: childEnvironment() },
  );
  if (generated.exitCode !== 0) throw new Error(generated.stderr.toString());
  const form = new FormData();
  form.set("file", Bun.file(recording), "smoke-voice.wav");
  const imported = await fetch(`${origin}/api/bestgen/projects/${projectId}/narration/import`, {
    method: "POST",
    headers: { Origin: origin },
    body: form,
    signal: AbortSignal.timeout(15_000),
  });
  if (!imported.ok) throw new Error(`Запись не подключилась. HTTP ${imported.status}.`);
  const { revision } = await imported.json();
  return revision as string;
}

async function checkExport(folder: string, projectId: string, revision: string) {
  const endpoint = origin + "/api/bestgen/exports";
  const created = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ projectId, revision }),
    signal: AbortSignal.timeout(10_000),
  });
  if (created.status !== 202) throw new Error(`Экспорт не запустился. HTTP ${created.status}.`);
  const { id } = await created.json();
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${endpoint}/${id}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Статус экспорта недоступен. HTTP ${response.status}.`);
    const job = await response.json();
    if (job.status === "failed") throw new Error(`Экспорт не выполнен. ${job.message}`);
    if (job.status === "ready") {
      const download = await fetch(new URL(job.downloadUrl, origin), {
        signal: AbortSignal.timeout(15_000),
      });
      const file = await download.blob();
      if (!download.ok || (await file.slice(4, 8).text()) !== "ftyp") {
        throw new Error(`Экспорт не вернул MP4. HTTP ${download.status}.`);
      }
      const output = join(folder, "smoke-export.mp4");
      await Bun.write(output, file);
      const ffprobe = join(process.env.BESTGEN_FFMPEG_DIR ?? "", "ffprobe.exe");
      const audio = Bun.spawnSync(
        [
          ffprobe,
          "-v",
          "error",
          "-select_streams",
          "a:0",
          "-show_entries",
          "stream=codec_type",
          "-of",
          "csv=p=0",
          output,
        ],
        { env: childEnvironment() },
      );
      if (audio.exitCode !== 0 || audio.stdout.toString().trim() !== "audio") {
        throw new Error("Экспортированный MP4 не содержит звуковой дорожки.");
      }
      process.stdout.write(`Экспорт MP4 с озвучкой доступен (${file.size} байт).\n`);
      return;
    }
    await Bun.sleep(500);
  }
  throw new Error("Bestgen не завершил пробный экспорт за 3 минуты.");
}
