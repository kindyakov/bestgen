import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, HTTPRequest } from "puppeteer-core";
import { api } from "../../apps/server/src/api";
import { historyFixture } from "./studio";

const apiPrefix = "/api/bestgen";
const preview = 'section[aria-label="Предпросмотр композиции"]';
const activePlayer = `${preview} hyperframes-player:not([inert])`;
const buildLoader = '[data-preview-loading="webm"]';
const decodeLoader = '[data-preview-loading="player"]';

function videoComposition(label: string) {
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>${label}</title></head><body>
<main data-composition-id="main" data-start="0" data-duration="1" data-width="1080" data-height="1920" data-no-timeline>
  <canvas data-bestgen-video-preview width="1080" height="1920" hidden></canvas>
</main>
<script>
const video = document.createElement("video");
video.src = "./.bestgen-preview.webm";
video.preload = "auto";
video.muted = true;
video.style.cssText = "width: 100%; height: 100%; object-fit: cover";
document.querySelector("main").append(video);
</script>
</body></html>`;
}

export async function checkVideoPreview(browser: Browser, origin: string, folder: string) {
  const previewPath = `${apiPrefix}/preview/`;
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.setViewport({ width: 1543, height: 900 });
    await page.setUserAgent({ userAgent: `${await browser.userAgent()} YaBrowser/99.0` });

    const media = Bun.file(new URL("./fixtures/solid-color.webm", import.meta.url));
    const history = historyFixture();

    let built = false;
    let decode = Promise.withResolvers<void>();
    const proxy = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname.startsWith(previewPath)) {
          if (url.pathname.endsWith("/.bestgen-preview.webm")) {
            await decode.promise;
            return new Response(media, {
              headers: {
                "Content-Type": "video/webm",
                "Access-Control-Allow-Origin": "*",
                "X-Content-Type-Options": "nosniff",
              },
            });
          }
          url.pathname = url.pathname.slice(apiPrefix.length);
          return api.fetch(new Request(url, { signal: request.signal }));
        }
        if (!url.pathname.endsWith("/watch")) return new Response(null, { status: 404 });
        const response = await api.fetch(new Request(url, { signal: request.signal }));
        response.headers.set("Access-Control-Allow-Origin", origin);
        return response;
      },
    });
    // Let Chromium navigate the cross-site frame and load its media over HTTP.
    const frameUrl = new URL(proxy.url);
    if (new URL(origin).hostname === frameUrl.hostname) frameUrl.hostname = "localhost";
    const frameOrigin = frameUrl.origin;
    const failures: string[] = [];

    async function respond(request: HTTPRequest) {
      const url = new URL(request.url());
      if (url.protocol === "data:" || url.protocol === "blob:") return request.continue();
      if (url.origin === proxy.url.origin && url.pathname.endsWith("/watch"))
        return request.continue();
      if (url.origin === frameOrigin && url.pathname.startsWith(previewPath))
        return request.continue();
      if (url.origin !== origin) return request.abort();
      if (!url.pathname.startsWith(`${apiPrefix}/`)) return request.continue();
      const path = url.pathname.slice(apiPrefix.length);
      if (path === "/desktop/update") {
        return request.respond({
          contentType: "application/json",
          body: JSON.stringify({ status: "disabled" }),
        });
      }
      if (path.endsWith("/watch")) {
        return request.respond({
          status: 307,
          headers: { Location: new URL(path, proxy.url).href },
        });
      }
      const response = await (async () => {
        if (path === "/projects/open") {
          const input = JSON.parse((await request.fetchPostData()) ?? "{}") as { folder?: string };
          assert.equal(input.folder, folder, "Only the isolated preview fixture can be opened");
        }
        if (path.endsWith("/chat/codex")) {
          const etag = '"fixture-chat"';
          if (request.headers()["if-none-match"] === etag)
            return new Response(null, { status: 304, headers: { ETag: etag } });
          return Response.json(history, { headers: { ETag: etag } });
        }
        if (path.endsWith("/chat/codex/options")) {
          return Response.json({ models: [], accepts: [], reasoningEfforts: [], skills: [] });
        }
        if (path.endsWith("/.bestgen-preview.webm") && url.searchParams.has("status")) {
          return Response.json(
            { status: built ? "ready" : "preparing" },
            {
              status: built ? 200 : 202,
              headers: {
                "Cache-Control": "no-store",
                "Access-Control-Allow-Origin": "*",
              },
            },
          );
        }

        const headers = new Headers(request.headers());
        if (headers.has("Origin")) {
          headers.set("Origin", process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030");
        }
        const upstream = await api.fetch(
          new Request(new URL(`${path}${url.search}`, url), {
            body: /^(GET|HEAD)$/.test(request.method()) ? undefined : await request.fetchPostData(),
            headers,
            method: request.method(),
          }),
        );
        if (path !== "/projects/open" || !upstream.ok) return upstream;
        const project = (await upstream.json()) as { previewUrl: string };
        return Response.json({
          ...project,
          previewUrl: new URL(project.previewUrl, frameOrigin).href,
        });
      })();
      if (!page.isClosed())
        await request.respond({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: new Uint8Array(await response.arrayBuffer()),
        });
    }

    try {
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        void respond(request).catch(async (error: unknown) => {
          if (page.isClosed() || request.isInterceptResolutionHandled()) return;
          failures.push(error instanceof Error ? error.message : String(error));
          await request.abort().catch(() => undefined);
        });
      });
      await page.evaluateOnNewDocument(
        (site, previewSite, activeFolder) => {
          if (window.parent !== window) {
            if (window.location.origin !== previewSite) return;
            // A probe can arrive before the composition installs its message bridge.
            const dropFirstProbe = (event: MessageEvent) => {
              if (event.source !== parent || event.data?.type !== "bestgen:watch-preview-frame")
                return;
              event.stopImmediatePropagation();
              document.documentElement.dataset.previewProbeDropped = "true";
              window.removeEventListener("message", dropFirstProbe, true);
            };
            window.addEventListener("message", dropFirstProbe, true);
            return;
          }
          if (window.location.origin !== site) return;
          localStorage.setItem(
            "bestgen.workspace",
            JSON.stringify({
              state: { activeFolder, recentFolders: [activeFolder] },
              version: 0,
            }),
          );
        },
        origin,
        frameOrigin,
        folder,
      );
      await Promise.all([
        page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.origin === origin && url.pathname === `${apiPrefix}/projects/open` && response.ok()
          );
        }),
        page.goto(origin, { waitUntil: "domcontentloaded" }),
      ]);
      const original = await page.waitForSelector(activePlayer, { visible: true });
      assert.ok(original);
      await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
      await page.waitForFunction(
        () =>
          document.querySelectorAll('[data-slot="conversation-content"] [data-tool-run]').length ===
          20,
      );

      const checkReplacement = async () => {
        const oldPlayer = await page.$(activePlayer);
        assert.ok(oldPlayer);
        const samePlayer = () =>
          oldPlayer.evaluate(
            (player, selector) =>
              player.isConnected &&
              document.querySelector(selector) === player &&
              getComputedStyle(player).opacity === "1",
            activePlayer,
          );
        const building = await page.waitForSelector(buildLoader, { visible: true });
        assert.ok(building);
        assert.match(
          await building.evaluate((element) => element.textContent ?? ""),
          /Показываем предыдущую версию/,
        );
        assert.ok(await samePlayer(), "Previous player disappeared during the WebM build");
        built = true;
        await page.waitForSelector(decodeLoader, { visible: true });
        await page.waitForSelector("hyperframes-player[inert]", { visible: true });
        assert.ok(await samePlayer(), "Previous player disappeared before media loaded");
        decode.resolve();
        await page.waitForSelector(decodeLoader, { hidden: true });
        assert.deepEqual(failures, [], "The preview fixture issued unexpected requests");
        assert.deepEqual(
          await page.$$eval(`${preview} [role="alert"]`, (alerts) =>
            alerts.map((alert) => alert.textContent),
          ),
          [],
        );
        assert.equal(await oldPlayer.evaluate((element) => element.isConnected), false);
        await page.waitForSelector(activePlayer, { visible: true });
        const frame = page
          .frames()
          .find((frame) => frame.url().includes("bestgen-preview-frame=1"));
        assert.ok(frame);
        assert.equal(
          await frame.evaluate(() => document.documentElement.dataset.previewProbeDropped),
          "true",
          "The test did not interrupt the first WebM readiness probe",
        );
      };

      const index = join(folder, "index.html");
      const watch = page.waitForResponse(
        (response) => response.url().endsWith("/watch") && response.ok(),
      );
      await writeFile(index, videoComposition("Переход с HTML на WebM"));
      await page.click('button[aria-label="Обновить превью"]');
      await checkReplacement();
      await watch;

      built = false;
      decode = Promise.withResolvers<void>();
      await writeFile(index, videoComposition("Новая ревизия WebM"));
      await checkReplacement();
      assert.deepEqual(failures, [], "The preview fixture issued unexpected requests");
      process.stdout.write(
        "PASS Yandex WebM refreshes with long chat history and a delayed frame acknowledgement\n",
      );
    } finally {
      decode.resolve();
      await context.close();
      proxy.stop(true);
    }
  } finally {
    if (!context.closed) await context.close();
  }
}
