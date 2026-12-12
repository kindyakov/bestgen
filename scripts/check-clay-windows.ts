import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import puppeteer, { type Browser, type Frame, type Page } from "puppeteer-core";
import { renderEnvironment } from "../packages/hyperframes/src/render";
import { verifyClayExports } from "./verify-clay-exports";
import { desktopPorts } from "./desktop-ports";
import { checkVisibleCut, clayWithVisibleMarkers, measureClayPlayback } from "./check-clay-webview";

function availablePort(port = 0) {
  const server = Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } });
  const available = server.port;
  server.stop(true);
  return available;
}

async function withStudio<T>(
  exe: string,
  project: string,
  work: string,
  check: (page: Page, frame: Frame) => Promise<T>,
) {
  for (const port of Object.values(desktopPorts)) availablePort(Number(port));
  const debugPort = availablePort(Number(process.env.BESTGEN_TEST_CDP_PORT ?? 0));
  const host = Bun.spawn([exe], {
    cwd: dirname(exe),
    env: {
      ...process.env,
      BESTGEN_STATE_DIR: join(work, basename(project) + "-state"),
      WEBVIEW2_USER_DATA_FOLDER: join(work, basename(project) + "-webview2"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + debugPort,
    },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: false,
  });
  let browser: Browser | undefined;
  let page: Page | undefined;
  try {
    const deadline = Date.now() + 90000;
    while (!page && Date.now() < deadline) {
      assert.equal(host.exitCode, null, "Windows Studio exited during startup");
      if (!browser)
        browser = await puppeteer
          .connect({ browserURL: "http://127.0.0.1:" + debugPort, defaultViewport: null })
          .catch(() => undefined);
      if (browser)
        page = (await browser.pages()).find(
          (p) => p.url() === "http://127.0.0.1:" + desktopPorts.studio + "/",
        );
      if (!page) await sleep(350);
    }
    assert.ok(page, "Windows Studio did not open its project picker in WebView2");
    page.setDefaultTimeout(75000);
    await page.locator('button[aria-controls="manual-project-path"]').click();
    await page.locator("#manual-project-path input").fill(project);
    await page.keyboard.press("Enter");
    const frame = await page.waitForFrame((f) => f.url().includes("/api/bestgen/preview/"));
    await frame.waitForFunction(() => Reflect.get(window, "__timelines")?.main?.duration() === 52, {
      polling: 250,
    });
    assert.deepEqual(
      await frame.evaluate(() => [
        document.querySelector("main")?.dataset.fps,
        document.querySelectorAll("[data-bestgen-scene]").length,
      ]),
      ["24", 6],
    );
    return await check(page, frame);
  } catch (error) {
    const message = await page
      ?.evaluate(() => document.querySelector('[role="alert"]')?.textContent)
      .catch(() => "");
    if (message) process.stderr.write(message + "\n");
    throw error;
  } finally {
    await browser?.disconnect();
    if (host.exitCode === null && host.pid) {
      // Only this run's host owns these workers and the isolated WebView2 profile.
      const close = Bun.spawn(
        [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(Get-Process -Id " + host.pid + " -ErrorAction SilentlyContinue).CloseMainWindow()",
        ],
        { stdout: "ignore", stderr: "ignore", windowsHide: true },
      );
      await close.exited;
      await Promise.race([host.exited, sleep(5000)]);
      if (host.exitCode === null)
        await Bun.spawn(["taskkill.exe", "/T", "/F", "/PID", String(host.pid)], {
          windowsHide: true,
        }).exited;
      await host.exited;
    }
  }
}

async function exportInStudio(page: Page, output: string) {
  const exportButton = await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Экспорт MP4" && !button.disabled,
    ),
  );
  const button = exportButton.asElement();
  assert.ok(button, "Export MP4 button is missing");
  const [job] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && new URL(r.url()).pathname === "/api/bestgen/exports",
    ),
    (await button.toElement("button")).click(),
  ]);
  assert.equal(job.status(), 202);
  process.stdout.write("Windows Studio started the 52 s Clay export\n");
  const selector = 'a[download][href*="/exports/"]';
  await page.waitForFunction(
    (sel) =>
      document.querySelector(sel) !== null ||
      [...document.querySelectorAll("button")].some((b) =>
        b.textContent?.includes("Повторить экспорт"),
      ),
    { timeout: 1200000, polling: 500 },
    selector,
  );
  const href = await page.evaluate(
    (sel) => document.querySelector<HTMLAnchorElement>(sel)?.href,
    selector,
  );
  assert.ok(href, await page.evaluate(() => document.body.innerText.slice(-2000)));
  const url = new URL(href);
  assert.equal(url.origin, new URL(page.url()).origin);
  assert.match(url.pathname, /^\/api\/bestgen\/exports\/[\w-]+\/download$/);
  const response = await fetch(url, { redirect: "error" });
  assert.equal(response.status, 200);
  await Bun.write(output, response);
  process.stdout.write(`Saved ${output}\n`);
}

const [variant, ...rest] = process.argv.slice(2);
assert.ok(
  process.platform === "win32" && variant && !rest.length,
  "Usage on Windows: bun run test:clay:windows <Clay variant folder>",
);
const source = await realpath(variant);
const original = await readFile(join(source, "index.html"), "utf8");
const rootFps = /(<main\b[^>]*?\bdata-fps=")(?:30|24)(")/g;
assert.equal(
  [...original.matchAll(rootFps)].length,
  1,
  "Expected a Clay composition at 24 or 30 FPS",
);
const exe = await realpath(
  process.env.BESTGEN_DESKTOP_EXE ?? join(process.env.LOCALAPPDATA!, "Bestgen", "bestgen.exe"),
);
const runtime = join(dirname(exe), "runtime");
const env = await renderEnvironment({
  ...process.env,
  BESTGEN_FFMPEG_DIR: join(runtime, "ffmpeg", "bin"),
  HYPERFRAMES_BROWSER_PATH: join(runtime, "chrome", "chrome-headless-shell.exe"),
});
const release = resolve(import.meta.dir, "../release");
await mkdir(release, { recursive: true });
const output = await mkdtemp(join(release, "clay-full-"));
const studio = join(output, "Clay-Studio-24fps.mp4");
const cliOutput = join(output, "Clay-CLI-24fps.mp4");
const work = await mkdtemp(join(await realpath(tmpdir()), "bestgen-clay-full-"));
const sha256 = async (path: string) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
try {
  const project = join(work, "Clay-24");
  const cutProject = join(work, "Clay-fractional");
  const html = original.replace(rootFps, (_, prefix, suffix) => prefix + "24" + suffix);
  for (const [folder, markup] of [
    [project, html],
    [cutProject, clayWithVisibleMarkers(html)],
  ] as const) {
    await mkdir(folder);
    await cp(join(source, "assets"), join(folder, "assets"), { recursive: true });
    await writeFile(join(folder, "index.html"), markup);
  }
  const require = createRequire(new URL("../packages/hyperframes/package.json", import.meta.url));
  const cli = join(dirname(require.resolve("hyperframes/package.json")), "bin", "hyperframes.mjs");
  const ffmpeg = env.HYPERFRAMES_FFMPEG_PATH!;
  await withStudio(exe, cutProject, work, (page, frame) => checkVisibleCut(page, frame, ffmpeg));
  await withStudio(exe, project, work, async (page) => {
    const executableVersion = Bun.spawnSync(
      [
        "powershell.exe",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "(Get-Item -LiteralPath $env:BESTGEN_CLAY_CHECK_EXE).VersionInfo.ProductVersion",
      ],
      { env: { ...process.env, BESTGEN_CLAY_CHECK_EXE: exe }, windowsHide: true },
    );
    const version = executableVersion.stdout.toString().trim();
    assert.ok(
      executableVersion.exitCode === 0 && version,
      "Cannot read Bestgen.exe product version",
    );
    const build = {
      desktop: { path: exe, version, sha256: await sha256(exe) },
      studioBuildId: (await readFile(join(runtime, "apps/studio/.next/BUILD_ID"), "utf8")).trim(),
      serverSha256: await sha256(join(runtime, "apps/server/dist/index.js")),
      renderAdapterSha256: await sha256(
        join(runtime, "node_modules/@bestgen/hyperframes/src/render.ts"),
      ),
      cli: {
        path: cli,
        version: require("hyperframes/package.json").version,
        sha256: await sha256(cli),
      },
      sourceIndexSha256: await sha256(join(source, "index.html")),
    };
    await writeFile(join(output, "build.json"), JSON.stringify(build, null, 2) + "\n");
    process.stdout.write(
      `Studio ${version}, build ${build.studioBuildId}, HyperFrames CLI ${build.cli.version}\n`,
    );
    const playback = await measureClayPlayback(page);
    await writeFile(join(output, "playback.json"), JSON.stringify(playback, null, 2) + "\n");
    await exportInStudio(page, studio);
  });
  const child = Bun.spawn(
    [
      process.execPath,
      cli,
      "render",
      project,
      "--fps",
      "24",
      "--workers",
      "2",
      "--format",
      "mp4",
      "--output",
      cliOutput,
    ],
    { cwd: project, env, stdout: "inherit", stderr: "inherit" },
  );
  assert.equal(await child.exited, 0, "CLI export failed");
  await verifyClayExports(studio, cliOutput, ffmpeg, env.HYPERFRAMES_FFPROBE_PATH!, work, project);
  process.stdout.write(`Verified exports in ${output}\n`);
} finally {
  await removeWork(work);
}

async function removeWork(work: string) {
  // WebView2 releases profile files asynchronously after the native host exits.
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(work, { recursive: true, force: true });
      break;
    } catch (error) {
      if (attempt === 15) throw error;
      await sleep(1000);
    }
  }
}
