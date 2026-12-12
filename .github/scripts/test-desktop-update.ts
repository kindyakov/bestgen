import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, cp, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { updateDiagnostics } from "./update-diagnostics";
import { snapshot } from "./update-snapshot";
import puppeteer, { type Browser, type ElementHandle, type Page } from "puppeteer-core";
import { desktopPorts } from "../../scripts/desktop-ports";

// Called only inside the clean-profile installer smoke test. Never add a
// configurable release origin or an unsigned test channel to the shipped app.
const [, , destination, artifacts, version] = process.argv;
assert.ok(
  destination && artifacts && version,
  "Expected installation, artifacts and target version",
);
const install = await realpath(destination);
const workspace = dirname(install);
assert.match(basename(workspace), /^bestgen-installer-/);
assert.equal(basename(install), "Bestgen Тест");
const exe = join(install, "bestgen.exe");
const runtime = join(install, "runtime");
const api = join(runtime, "apps/server/dist/index.js");
const channel = /^\d+\.\d+\.\d+-([^.]+)/.exec(version.split("+").shift()!)?.[1];
const previous = channel ? `0.0.0-${channel}.0` : "0.0.0";
assert.equal(Bun.semver.order(version, previous), 1);
const setupName = "Bestgen-windows-x64-setup.exe";
const runtimeName = "Bestgen-windows-x64-runtime.tar.gz";
const tag = "v" + version;
const releaseApi = "https://api.github.com/repos/kindyakov/bestgen/releases";
const download = "https://github.com/kindyakov/bestgen/releases/download";

async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of Bun.file(file).stream()) hash.update(chunk);
  return "sha256:" + hash.digest("hex");
}

function log(...args: string[]) {
  process.stdout.write(args.join(" ") + "\n");
}
const diagnostics = updateDiagnostics(workspace);
const original = await digest(exe);
const originalApi = await digest(api);
const assets = await Promise.all(
  [setupName, runtimeName].map(async (name) => {
    const file = join(artifacts, name);
    return { name, size: Bun.file(file).size, state: "uploaded", digest: await digest(file) };
  }),
);
const release = { tag_name: tag, prerelease: !!channel, draft: false, assets };
const requests: string[] = [];
// Hold the transfer at two known byte counts. A fixed nonzero percentage must fail.
const checkpoints = [0.1, 0.65].map((fraction) => ({
  fraction,
  reached: Promise.withResolvers<void>(),
  resume: Promise.withResolvers<void>(),
}));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 120,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    requests.push(path);

    if (path === "/releases") return Response.json([release]);
    if (path === `/releases/tags/${tag}`) return Response.json(release);
    for (const { name, size } of assets) {
      if (path !== `/download/${tag}/${name}`) continue;
      const file = Bun.file(join(artifacts, name));
      if (name === setupName) {
        diagnostics.setupRequested = true;
        return new Response(file);
      }
      diagnostics.runtimeSize = size;
      let sent = 0;
      let next = 0;
      const bytes = file.stream().pipeThrough(
        new TransformStream({
          async transform(chunk, controller) {
            const checkpoint = checkpoints[next];
            if (checkpoint && sent >= size * checkpoint.fraction) {
              next++;
              checkpoint.reached.resolve();
              await checkpoint.resume.promise;
            }
            controller.enqueue(chunk);
            sent += chunk.byteLength;
            diagnostics.runtimeBytes = sent;
          },
        }),
      );
      return new Response(bytes, { headers: { "Content-Length": String(size) } });
    }
    return new Response(null, { status: 404 });
  },
});

async function preparePreviousVersion() {
  // Compile the actual updater at a lower version, with only the network
  // endpoints switched in a disposable copy. The target setup stays untouched.
  const source = resolve(import.meta.dir, "../../apps");
  const fixture = join(workspace, "desktop");
  const tauri = join(fixture, "src-tauri");
  const markers = "server/src/infrastructure/user-files.json";
  await cp(join(source, markers), join(workspace, markers));
  await cp(join(source, "desktop/src-tauri"), tauri, {
    recursive: true,
    filter: (path) => !["target", "gen"].includes(basename(path)),
  });
  await cp(join(source, "desktop/startup"), join(fixture, "startup"), { recursive: true });
  await cp(
    join(source, "studio/public/studio-loader"),
    join(workspace, "studio/public/studio-loader"),
    { recursive: true },
  );
  const script = join(tauri, "update.ps1");
  const origin = server.url.origin;
  const helper = (await readFile(script, "utf8"))
    .replace(releaseApi, origin + "/releases")
    .replace(download, origin + "/download")
    .replace("--proto '=https'", "--proto '=http'");
  assert.ok(helper.includes(origin + "/releases/tags/$tag"));
  assert.ok(helper.includes(origin + "/download/$tag/$Name"));
  await writeFile(script, helper);
  const target = process.env.CARGO_TARGET_DIR ?? join(workspace, "target");
  const build = Bun.spawn(
    ["cargo", "build", "--locked", "--manifest-path", join(tauri, "Cargo.toml")],
    {
      env: {
        ...process.env,
        CARGO_TARGET_DIR: target,
        TAURI_CONFIG: JSON.stringify({ version: previous }),
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  assert.equal(await build.exited, 0, "Previous desktop build failed");
  const bundle = await readFile(api, "utf8");
  assert.ok(bundle.includes(releaseApi));
  await writeFile(api, bundle.replaceAll(releaseApi, origin + "/releases"));
  await copyFile(join(target, "debug/bestgen-desktop.exe"), exe);
  assert.notEqual(await digest(exe), original);
}

let browser: Browser | undefined;
const profile = join(workspace, "webview");
const activePort = join(profile, "EBWebView", "DevToolsActivePort");

async function studio(expected: string) {
  const deadline = Date.now() + 240_000;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      if (!browser?.connected) {
        // Each WebView2 process owns its port, including the one started by the updater.
        const [port, path] = (await readFile(activePort, "utf8")).split(/\r?\n/);
        assert.ok(port && /^\d+$/.test(port) && path?.startsWith("/devtools/browser/"));
        browser = await puppeteer.connect({
          browserWSEndpoint: `ws://127.0.0.1:${port}${path}`,
          defaultViewport: null,
        });
        log("Connected to WebView2", expected);
      }
      const page = (await browser.pages()).find((page) =>
        page.url().startsWith(`http://127.0.0.1:${desktopPorts.studio}/`),
      );
      if (page) {
        diagnostics.attach(page);
        last = await page.evaluate(() => Reflect.get(window, "__BESTGEN_DESKTOP_VERSION__"));
        if (last === expected) {
          page.setDefaultTimeout(60_000);
          await page.waitForSelector('button[aria-label="Настройки"]', { visible: true });
          log("WebView2 ready", expected);
          return page;
        }
      }
    } catch (error) {
      last = error;
    }
    await Bun.sleep(500);
  }
  throw new Error(`WebView2 did not start version ${expected}. Last observation: ${last}`);
}

const project = join(workspace, "Video project");
const variant = "Версия для монтажа";
const selected = `button[aria-label="Выбрать вариант, текущий ${variant}"]`;

async function activeProject(page: Page) {
  await page.waitForSelector(selected, { visible: true });
  await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
  const state = await page.evaluate(
    () => JSON.parse(localStorage.getItem("bestgen.workspace") ?? "{}").state,
  );
  assert.equal(await realpath(state.recentFolders[0]), await realpath(project));
  const active = await realpath(state.activeFolder);
  assert.equal(dirname(active), join(await realpath(project), ".bestgen", "variants"));
  return { active, html: await digest(join(active, "index.html")) };
}

async function openProjectVariant(page: Page) {
  await page.locator('button[aria-controls="manual-project-path"]').click();
  await page.locator("#manual-project-path input").fill(project);
  await page.keyboard.press("Enter");
  await page.waitForSelector(
    'section[aria-label="Предпросмотр композиции"] button[aria-label="Воспроизвести"]',
    { visible: true },
  );
  await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
  await page.locator('button[aria-label="Выбрать вариант, текущий Основной"]').click();
  const create = await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === "Новый ролик",
    ),
  );
  const item = create.asElement() as ElementHandle<HTMLElement> | null;
  assert.ok(item);
  await item.click();
  log("Opened the new variant dialog");
  await page.locator('[role="dialog"] input').fill(variant);
  await page.locator('[role="dialog"] button[type="submit"]').click();
  await page.waitForSelector('[role="dialog"]', { hidden: true });
  return activeProject(page);
}

async function verifyProgress(page: Page) {
  const setup = assets.find((asset) => asset.name === setupName)!;
  const runtime = assets.find((asset) => asset.name === runtimeName)!;
  let previousPercent = 0;
  for (const checkpoint of checkpoints) {
    assert.ok(
      await Promise.race([checkpoint.reached.promise.then(() => true), Bun.sleep(60_000)]),
      "Archive did not reach the next progress checkpoint",
    );
    const expected = Math.floor(
      (100 * (setup.size + runtime.size * checkpoint.fraction)) / (setup.size + runtime.size),
    );
    const handle = await page.waitForFunction(
      (target: number, previous: number) => {
        const bar = document.querySelector('[data-slot="toast"] [role="progressbar"]');
        const value = Number(bar?.getAttribute("aria-valuenow"));
        return bar?.getBoundingClientRect().width &&
          value > previous &&
          Math.abs(value - target) <= 1
          ? value
          : false;
      },
      {},
      expected,
      previousPercent,
    );
    previousPercent = Number(await handle.jsonValue());
    log("WebView2 download progress", previousPercent + "%");
    diagnostics.checkpoints.push(previousPercent);
    if (process.argv.includes("--probe-failure")) {
      await page.evaluate(() => {
        const field = document.createElement("input");
        field.value = "private-probe-value";
        document.body.prepend(field);
        window.dispatchEvent(new ErrorEvent("error", { message: "private-probe-value" }));
      });
      await writeFile(
        join(workspace, "setup.log"),
        "Download failed (curl exit code 56). private-probe-value\n",
        { flag: "a" },
      );
      throw new Error("Intentional diagnostic probe");
    }
    checkpoint.resume.resolve();
  }
}

try {
  diagnostics.step = "user data matrix";
  const data = join(install, "User data");
  const seed = Bun.spawn(
    [process.execPath, join(import.meta.dir, "test-update-data.ts"), exe, data],
    {
      env: { ...process.env, BESTGEN_STATE_DIR: join(data, "state") },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  assert.equal(await seed.exited, 0, "User data checks failed");
  const saved = await snapshot(data);
  diagnostics.step = "prepare previous version";
  await preparePreviousVersion();
  const scratch = join(workspace, "update-temp");
  await mkdir(scratch);
  const app = Bun.spawn([exe], {
    cwd: install,
    env: {
      ...process.env,
      TMP: scratch,
      TEMP: scratch,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=0",
    },
    stdout: "inherit",
    stderr: "inherit",
  });
  diagnostics.step = "start previous Studio";
  void app.exited.then((code) => log("Previous Studio exit code", String(code)));
  const page = await studio(previous);
  diagnostics.step = "create project variant";
  const before = await openProjectVariant(page);
  log("Created and selected project variant", variant);
  diagnostics.step = "open update notification";
  const action = '[data-slot="toast-action"]';
  await page.waitForSelector(action, { visible: true });
  assert.equal(await page.$eval(action, (el) => el.textContent), "Обновить");
  await page.locator(action).click();
  diagnostics.step = "download and verify";
  await verifyProgress(page);
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent === "Установить и перезапустить",
    {},
    action,
  );
  assert.equal(app.exitCode, null, "Studio exited before confirmation");
  assert.ok((await readdir(scratch)).some((name) => name.startsWith("bestgen-update-")));
  diagnostics.step = "install and restart";
  await page.locator(action).click();
  assert.equal(
    await Promise.race([app.exited, Bun.sleep(60_000)]),
    0,
    "Old Studio did not exit cleanly",
  );
  await browser?.disconnect();
  const after = await studio(version);
  diagnostics.step = "verify restored user data";
  assert.deepEqual(await activeProject(after), before);
  await after.locator('button[aria-label="Настройки"]').click();
  await after.waitForFunction(() => {
    const values = [...document.querySelectorAll<HTMLInputElement>("fieldset input")].map(
      (input) => input.value,
    );
    return values.includes("smoke-model") && values.includes("smoke-voice");
  });
  log("Restored the selected variant, timeline and narration settings");
  await after.waitForFunction(
    (expected) =>
      document
        .querySelector('[aria-labelledby="desktop-update-title"]')
        ?.textContent?.includes("Версия " + expected),
    {},
    version,
  );
  assert.equal(await digest(exe), original);
  assert.deepEqual(await snapshot(data), saved, "Update changed user data");
  assert.equal(await digest(api), originalApi);
  assert.ok(await Bun.file(join(runtime, ".bestgen-runtime")).exists());
  assert.ok(!(await readdir(install)).includes("runtime.installing"));
  assert.ok(!(await readdir(scratch)).some((name) => name.startsWith("bestgen-update-")));
  assert.deepEqual(requests, [
    "/releases",
    `/releases/tags/${tag}`,
    `/download/${tag}/${setupName}`,
    `/download/${tag}/${runtimeName}`,
  ]);
  log(`In-app update ${previous} → ${version} passed, including automatic WebView2 restart.`);
} catch (error) {
  await Promise.race([
    diagnostics.save().catch(() => process.stderr.write("Incomplete WebView2 diagnostics\n")),
    Bun.sleep(12_000),
  ]);
  throw error;
} finally {
  for (const checkpoint of checkpoints) checkpoint.resume.resolve();
  server.stop(true);
  await browser?.disconnect();
}
