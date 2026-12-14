import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserGroups, checkStudio } from "../tests/browser/studio";
import { browserSelection } from "../tests/browser/selection";
import { browserExecutable } from "./browser-executable";

const studioDirectory = fileURLToPath(new URL("../apps/studio/", import.meta.url));

async function waitForStudio(studio: Bun.Subprocess<"ignore", "pipe", "inherit">) {
  const read = studio.stdout.getReader();
  const timeout = setTimeout(() => studio.kill(), 20_000);
  const decoder = new TextDecoder();
  let output = "";
  let origin: string | undefined;
  try {
    while (!origin) {
      const { done, value } = await read.read();
      if (done) throw new Error("Студия завершилась до запуска браузерной проверки.");
      const chunk = decoder.decode(value, { stream: true });
      process.stdout.write(chunk);
      output = (output + chunk).slice(-4096);
      origin = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    }
  } finally {
    clearTimeout(timeout);
    read.releaseLock();
  }
  void studio.stdout
    .pipeTo(
      new WritableStream<Uint8Array>({
        write(chunk) {
          process.stdout.write(chunk);
        },
      }),
    )
    .catch(() => undefined);
  return origin;
}

async function checkStudioReady(url: URL) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
    await response?.body?.cancel();
    if (response?.ok) return;
    await Bun.sleep(200);
  }
  throw new Error("Студия не ответила за 20 секунд.");
}

const selection = browserSelection(process.argv.slice(2), browserGroups);
if (selection.help) {
  process.stdout.write("bun run test:browser [--group <группа>] [--match <часть названия>]\n");
  process.stdout.write(`Группы\n${browserGroups.join("\n")}\n`);
  process.exit(0);
}
const executablePath = await browserExecutable();
const existingStudio = process.env.BESTGEN_TEST_STUDIO_URL;
if (!existingStudio && !(await Bun.file(join(studioDirectory, ".next", "BUILD_ID")).exists()))
  throw new Error("Сборка студии отсутствует. Выполните bun run build.");

const temporary = await mkdtemp(join(await realpath(tmpdir()), "bestgen-browser-"));
const studio = existingStudio
  ? undefined
  : Bun.spawn(
      [process.execPath, "--bun", "next", "start", "--hostname", "127.0.0.1", "--port", "0"],
      { cwd: studioDirectory, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
    );
try {
  const url = new URL(studio ? await waitForStudio(studio) : (existingStudio ?? ""));
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname))
    throw new Error("Браузерные проверки принимают только локальный HTTP-адрес студии.");
  await checkStudioReady(url);
  const project = join(temporary, "studio-fixture");
  await mkdir(project);
  const browser = await puppeteer.launch({
    executablePath,
    headless: /chrome-headless-shell(?:\.exe)?$/i.test(executablePath) ? "shell" : true,
    userDataDir: join(temporary, "profile"),
    args: ["--disable-background-networking", "--no-first-run"],
  });
  try {
    await checkStudio(browser, url.origin, project, selection);
  } finally {
    await browser.close();
  }
} finally {
  if (studio) {
    studio.kill();
    await studio.exited;
  }
  if ((await realpath(temporary)) === temporary)
    await rm(temporary, { recursive: true, force: true, maxRetries: 3 });
}
