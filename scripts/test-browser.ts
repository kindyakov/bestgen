import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { checkStudio } from "../tests/browser/studio";
import { checkVideoPreview } from "../tests/browser/video-preview";

const studioDirectory = fileURLToPath(new URL("../apps/studio/", import.meta.url));

async function browserExecutable() {
  const override = process.env.BESTGEN_TEST_BROWSER;
  const candidates = override
    ? [override]
    : process.platform === "win32"
      ? [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
          .filter((directory): directory is string => Boolean(directory))
          .flatMap((directory) => [
            join(directory, "Microsoft", "Edge", "Application", "msedge.exe"),
            join(directory, "Google", "Chrome", "Application", "chrome.exe"),
          ])
      : [
          "/usr/bin/chromium",
          "/usr/bin/google-chrome",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ];
  for (const candidate of candidates) {
    if (await Bun.file(candidate).exists()) return candidate;
  }
  throw new Error(
    "Укажите путь к Chromium, Chrome, Edge или Яндекс Браузеру в BESTGEN_TEST_BROWSER.",
  );
}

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
    await checkStudio(browser, url.origin, project);
    const previewProject = join(temporary, "video-preview-fixture");
    await mkdir(previewProject);
    await checkVideoPreview(browser, url.origin, previewProject);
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
