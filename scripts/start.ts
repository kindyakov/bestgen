import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const smoke = process.argv.includes("--smoke");
const apiPort = process.env.BESTGEN_API_PORT ?? "4310";
const studioPort = process.env.BESTGEN_STUDIO_PORT ?? "3000";
const origin = "http://127.0.0.1:" + studioPort;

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
  const apiArgs = ["apps/server/dist/index.js"];
  if (await Bun.file(join(root, "apps/server/.env.local")).exists()) {
    apiArgs.unshift("--env-file=apps/server/.env.local");
  }
  children.push(
    Bun.spawn([process.execPath, ...apiArgs], {
      cwd: root,
      env: { ...process.env, BESTGEN_API_PORT: apiPort, BESTGEN_STUDIO_ORIGIN: origin },
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  children.push(
    Bun.spawn(
      [process.execPath, "--bun", "next", "start", "--hostname", "127.0.0.1", "--port", studioPort],
      {
        cwd: join(root, "apps/studio"),
        env: { ...process.env, BESTGEN_API_PORT: apiPort },
        stdout: "inherit",
        stderr: "inherit",
      },
    ),
  );

  const exited = Promise.race(children.map((child) => child.exited));
  if (smoke) {
    await Promise.race([
      checkPackage(),
      exited.then((code) => {
        throw new Error("Процесс Bestgen завершился с кодом " + code + ".");
      }),
    ]);
  } else {
    process.exitCode = await exited;
  }
} finally {
  stop();
  await Promise.all(children.map((child) => child.exited));
}

async function checkPackage() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const response = await fetch(origin + "/api/bestgen/health", {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok && (await response.json()).status === "ok") {
      const page = await fetch(origin);
      if (!page.ok || !(await page.text()).includes("Bestgen")) {
        throw new Error("Студия Bestgen не открылась.");
      }
      await checkPreview();
      process.stdout.write(
        "Студия, превью и загрузка файлов через API доступны из распакованной сборки.\n",
      );
      return;
    }
    await Bun.sleep(250);
  }
  throw new Error("Студия Bestgen не запустилась за 30 секунд.");
}

async function checkPreview() {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-release-"));
  try {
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
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
