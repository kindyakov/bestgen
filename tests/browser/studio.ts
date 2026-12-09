import assert from "node:assert/strict";
import type { Browser, HTTPRequest, Page } from "puppeteer-core";
import { api } from "../../apps/server/src/api";
import type { ChatState } from "../../packages/workerdeck/src/chat";

const loader = '[data-studio-loading="true"]';
const preview = 'section[aria-label="Предпросмотр композиции"]';
const play = `${preview} button[aria-label="Воспроизвести"]`;
const sidebar = '[aria-label="Проекты и материалы"]';
const sidePanel = '[data-studio-overlay="sidebar"][data-open]';
const backdrop = ".studio-overlay-backdrop";
const transcript = '[data-slot="conversation-content"]';
const fullscreenTable = '[data-streamdown="table-fullscreen"]';
const idleChat: ChatState & { available: boolean } = {
  available: true,
  running: false,
  messages: [],
};

function holdRequest() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { wait: promise, release: resolve };
}

async function fixtureResponse(
  request: HTTPRequest,
  path: string,
  folder: string,
  chat: ChatState,
  gates?: { open: Promise<void>; preview: Promise<void> },
): Promise<Response> {
  if (path === "/projects/open" && request.method() === "POST") {
    const body = await request.fetchPostData();
    assert.equal(
      JSON.parse(body ?? "{}").folder,
      folder,
      "Only the isolated fixture can be opened",
    );
    await gates?.open;
    return api.request(path, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "GET" && path.endsWith("/chat/codex")) return Response.json(chat);
  if (request.method() === "GET" && path.endsWith("/chat/codex/options")) {
    return Response.json({ models: [], accepts: [], reasoningEfforts: [], skills: [] });
  }
  if (
    request.method() === "POST" &&
    path.startsWith("/preview/") &&
    path.endsWith("/player-ready")
  ) {
    return api.request(path, {
      method: "POST",
      body: await request.fetchPostData(),
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3000",
      },
    });
  }
  if (request.method() === "GET" && (path.startsWith("/preview/") || path.includes("/timeline/"))) {
    if (path.startsWith("/preview/") && path.endsWith("/index.html")) await gates?.preview;
    return api.request(path);
  }
  throw new Error(`Unexpected fixture request: ${request.method()} ${path}`);
}

export async function checkStudio(browser: Browser, origin: string, folder: string) {
  async function check(
    name: string,
    action: (page: Page) => Promise<void>,
    chat = idleChat,
    gates?: { open: Promise<void>; preview: Promise<void> },
  ) {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const failures: string[] = [];
      page.setDefaultTimeout(12_000);
      await page.setViewport({ width: 1543, height: 900 });
      await page.evaluateOnNewDocument(
        (site, activeFolder) => {
          if (window.location.origin !== site || window.parent !== window) return;
          localStorage.setItem("bestgen.theme", "dark");
          localStorage.setItem(
            "bestgen.workspace",
            JSON.stringify({
              state: { activeFolder, recentFolders: [activeFolder] },
              version: 0,
            }),
          );
        },
        origin,
        folder,
      );
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        void (async () => {
          try {
            const url = new URL(request.url());
            if (url.protocol === "data:" || url.protocol === "blob:")
              return await request.continue();
            if (url.origin !== origin) return await request.abort();
            const prefix = "/api/bestgen";
            if (!url.pathname.startsWith(`${prefix}/`)) return await request.continue();
            const response = await fixtureResponse(
              request,
              url.pathname.slice(prefix.length),
              folder,
              chat,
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
        throw new Error(`${name} failed${failures.length ? ` (${failures.join("; ")})` : ""}`, {
          cause: error,
        });
      }
      process.stdout.write(`PASS ${name}\n`);
    } finally {
      await context.close();
    }
  }

  const open = holdRequest();
  const waitingPreview = holdRequest();
  await check(
    "Saved project restores while a slow preview loads",
    async (page) => {
      try {
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector(loader, { visible: true });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        assert.equal(
          await page.evaluate(() => document.body.innerText.includes("Выбрать папку")),
          false,
        );
        open.release();
        await page.waitForSelector(loader, { hidden: true });
        await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
        assert.equal(
          await page.$(play),
          null,
          "Preview unexpectedly loaded before its response was released",
        );
        assert.equal(
          await page.$eval(preview, (panel) => Boolean(panel.closest("[inert]"))),
          false,
        );
        const reported = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        waitingPreview.release();
        await reported;
        await page.waitForSelector(play, { visible: true });
      } finally {
        open.release();
        waitingPreview.release();
      }
    },
    idleChat,
    { open: open.wait, preview: waitingPreview.wait },
  );

  await check("Sidebar switches panels without closing or undimming the editor", async (page) => {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    await page.waitForSelector(loader, { hidden: true });
    const trigger = (name: string) => `${sidebar} button[aria-label="${name}"]`;
    const previewBounds = () =>
      page.$eval(preview, (element) => {
        const { x, width } = element.getBoundingClientRect();
        return { x, width };
      });
    const originalBounds = await previewBounds();
    await page.click(trigger("Проекты"));
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 1,
      {},
      backdrop,
    );
    const panel = await page.waitForSelector(sidePanel);
    assert.ok(panel, "Projects panel did not open");
    await panel.evaluate((element) => {
      const observer = new MutationObserver(() => {
        if (!element.hasAttribute("data-open")) element.setAttribute("data-smoke-closed", "");
      });
      observer.observe(element, { attributeFilter: ["data-open"] });
    });
    for (const section of ["Библиотека", "Файлы проекта", "Проекты"]) {
      await page.click(trigger(section));
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "true",
        {},
        trigger(section),
      );
      const intact: boolean = await panel.evaluate(
        (element, shade) =>
          element.isConnected &&
          !element.hasAttribute("data-smoke-closed") &&
          Number(getComputedStyle(document.querySelector(shade)!).opacity) === 1,
        backdrop,
      );
      assert.equal(intact, true, `${section} closed the panel or cleared the backdrop`);
      assert.deepEqual(await previewBounds(), originalBounds);
    }
    await page.keyboard.press("Escape");
    await page.waitForSelector(sidePanel, { hidden: true });
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 0,
      {},
      backdrop,
    );
  });

  await check(
    "Long chat scrolls and opens grouped calls and a fullscreen table",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      const groups = `${transcript} [data-tool-run]`;
      const card = '[data-slot="tool-call"]';
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 20,
        {},
        groups,
      );
      assert.equal((await page.$$(card)).length, 0, "Collapsed runs mounted individual tool cards");
      const content = await page.waitForSelector(transcript);
      assert.ok(content, "Conversation is missing");
      await content.evaluate((element) => {
        const scroll = element.parentElement!;
        scroll.scrollTop = scroll.scrollHeight;
      });
      const before = await content.evaluate((element) => {
        const scroll = element.parentElement!;
        const { x, y, width, height } = scroll.getBoundingClientRect();
        return { top: scroll.scrollTop, x: x + width / 2, y: y + height / 2 };
      });
      assert.ok(before.top > 1000, "Test transcript did not overflow");
      await page.mouse.move(before.x, before.y);
      await page.mouse.wheel({ deltaY: -560 });
      await page.waitForFunction(
        (selector, top) =>
          (document.querySelector(selector)?.parentElement?.scrollTop ?? top) < top - 250,
        {},
        transcript,
        before.top,
      );
      const lastGroup = (await page.$$(`${groups} > button`)).at(-1);
      assert.ok(lastGroup, "Missing group summary");
      assert.match(await lastGroup.evaluate((element) => element.innerText), /12/);
      await lastGroup.click();
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 12,
        {},
        card,
      );
      await page.click(`${card}[data-state="failed"] > button`);
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.includes("Ошибка проверки рендера"),
        {},
        `${card}[data-state="failed"]`,
      );
      await lastGroup.click();
      await page.waitForSelector(card, { hidden: true });

      const expand = (
        await page.$$('[data-streamdown="table-wrapper"] button[title*="ullscreen"]')
      ).at(-1);
      assert.ok(expand, "Table fullscreen control is missing");
      await expand.click();
      const table = await page.waitForSelector(fullscreenTable, { visible: true });
      assert.ok(table);
      const surface = await table.evaluate((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          fillsViewport: width === innerWidth && height === innerHeight,
          background: getComputedStyle(element.firstElementChild!).backgroundColor,
          rows: element.querySelectorAll("tbody tr").length,
        };
      });
      assert.equal(surface.fillsViewport, true);
      assert.notEqual(
        surface.background,
        "rgba(0, 0, 0, 0)",
        "Expanded table has a transparent surface",
      );
      assert.equal(surface.rows, 2);
      await page.waitForFunction(
        (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 1,
        {},
        backdrop,
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(fullscreenTable, { hidden: true });
    },
    historyFixture(),
  );
}

function historyFixture(): typeof idleChat {
  const table =
    "| Голос | Длительность | Путь |\n| --- | ---: | --- |\n| eve | 3,24 с | assets/eve.mp3 |\n| ara | 3,24 с | assets/ara.mp3 |";
  const messages: ChatState["messages"] = [];
  for (let turn = 0; turn < 20; turn++) {
    messages.push({ id: `prompt-${turn}`, role: "author", text: `Собери сцену ${turn + 1}.` });
    for (let call = 0; call < 12; call++) {
      const failed = call === 2;
      messages.push({
        id: `tool-${turn}-${call}`,
        kind: "tool",
        name: call % 2 ? "CodexCommand" : "CodexFileChange",
        input: { file: "index.html" },
        status: failed ? "failed" : "settled",
        result: { text: failed ? "Ошибка проверки рендера" : "Готово", isError: failed },
      });
    }
    messages.push({ id: `answer-${turn}`, role: "agent", text: `Озвучка готова.\n\n${table}` });
  }
  return { ...idleChat, messages };
}
