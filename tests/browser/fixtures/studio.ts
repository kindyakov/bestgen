import assert from "node:assert/strict";
import type { Browser, HTTPRequest, Page } from "puppeteer-core";
import { api } from "../../../apps/server/src/api";
import { previewFrameUrl } from "../../../apps/studio/src/features/editor/preview-frame";
import { idleChat, fixtureResponse, type FixtureGates } from "./requests";
import type { RunBrowserScenario } from "../selection";

export const previewPath = "/api/bestgen/preview/";

type ScenarioOptions = {
  chat?: typeof idleChat;
  chatForPath?: (
    path: string,
    request: HTTPRequest,
  ) => typeof idleChat | Response | undefined | Promise<typeof idleChat | Response | undefined>;
  gates?: FixtureGates;
  freshFolder?: string;
  desktopUpdate?: { installedVersion: string; respond: () => Response };
  restoreFolder?: boolean;
};
export type Studio = ReturnType<typeof studioFixture>;
export function studioFixture(
  browser: Browser,
  origin: string,
  folder: string,
  run: RunBrowserScenario,
) {
  async function check(
    name: string,
    action: (page: Page) => Promise<void>,
    {
      chat = idleChat,
      chatForPath,
      gates,
      freshFolder,
      desktopUpdate,
      restoreFolder = !freshFolder,
    }: ScenarioOptions = {},
  ) {
    await run(name, () =>
      exercise(action, { chat, chatForPath, gates, freshFolder, desktopUpdate, restoreFolder }),
    );
  }

  async function exercise(
    action: (page: Page) => Promise<void>,
    {
      chat = idleChat,
      chatForPath,
      gates,
      freshFolder,
      desktopUpdate,
      restoreFolder,
    }: ScenarioOptions,
  ) {
    const context = await browser.createBrowserContext();
    // Puppeteer request.respond buffers the body, so stream file events over HTTP.
    const events = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (!/^\/projects\/[a-f0-9]{64}\/watch$/.test(path))
          return new Response(null, { status: 404 });
        const response = await api.request(path, { signal: request.signal });
        response.headers.set("Access-Control-Allow-Origin", origin);
        return response;
      },
    });
    try {
      const page = await context.newPage();
      const failures: string[] = [];
      page.setDefaultTimeout(12_000);
      await page.setViewport({ width: 1543, height: 900 });
      await page.evaluateOnNewDocument(
        (site, fixtureFolder, restoreFolder, installedVersion) => {
          if (window.location.origin !== site || window.parent !== window) return;
          if (installedVersion)
            Object.assign(window, { __BESTGEN_DESKTOP_VERSION__: installedVersion });
          localStorage.setItem("bestgen.theme", "dark");
          if (localStorage.getItem("bestgen.workspace")) return;
          localStorage.setItem(
            "bestgen.workspace",
            JSON.stringify({
              state: {
                activeFolder: restoreFolder ? fixtureFolder : null,
                recentFolders: [fixtureFolder],
              },
              version: 0,
            }),
          );
        },
        origin,
        freshFolder ?? folder,
        restoreFolder,
        desktopUpdate?.installedVersion,
      );
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        void (async () => {
          try {
            const url = new URL(request.url());
            if (url.origin === events.url.origin && url.pathname.endsWith("/watch"))
              return await request.continue();
            if (url.protocol === "data:" || url.protocol === "blob:")
              return await request.continue();
            if (
              url.origin !== origin &&
              !(
                url.pathname.startsWith(previewPath) &&
                url.origin === new URL(previewFrameUrl(url.pathname, origin)).origin
              )
            )
              return await request.abort();
            const prefix = "/api/bestgen";
            if (!url.pathname.startsWith(`${prefix}/`)) return await request.continue();
            const path = url.pathname.slice(prefix.length);
            if (path.endsWith("/watch") && gates?.disconnectOnce) {
              gates.disconnectOnce = false;
              return await request.respond({ status: 404 });
            }
            if (path.endsWith("/watch"))
              return await request.respond({
                status: 307,
                headers: { Location: new URL(path, events.url).href },
              });
            const chatResponse = path.includes("/chat/")
              ? await chatForPath?.(path, request)
              : undefined;
            const response =
              path === "/desktop/update"
                ? (desktopUpdate?.respond() ?? Response.json({ status: "disabled" }))
                : chatResponse instanceof Response
                  ? chatResponse
                  : await fixtureResponse(
                      request,
                      path,
                      freshFolder ?? folder,
                      chatResponse ?? chat,
                      gates,
                    );
            if (!page.isClosed())
              await request.respond({
                status: response.status,
                headers: Object.fromEntries(response.headers),
                body: new Uint8Array(await response.arrayBuffer()),
              });
          } catch (error) {
            if (!page.isClosed() && !request.isInterceptResolutionHandled()) {
              failures.push(error instanceof Error ? error.message : String(error));
              await request.abort().catch(() => undefined);
            }
          }
        })();
      });
      try {
        await action(page);
        assert.deepEqual(failures, [], "The browser issued unexpected requests");
      } catch (error) {
        if (!failures.length) throw error;
        throw new Error(failures.join("\n"), { cause: error });
      }
    } finally {
      await context.close();
      events.stop(true);
    }
  }

  return { check, origin, folder, browser };
}
