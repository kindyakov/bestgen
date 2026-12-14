import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { publishCard } from "../../../apps/server/test/interactive-card-fixture";
import {
  styleComparison,
  writeStyleComparisonAssets,
} from "../../../apps/server/test/style-comparison-fixture";
import type { Studio } from "../fixtures/studio";

async function openStudio(page: Page, origin: string) {
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const loader = document.querySelector("[data-studio-loading]");
    return (
      loader?.getAttribute("data-studio-loading") === "false" &&
      Number(getComputedStyle(loader).opacity) < 0.02
    );
  });
}

export async function checkStyleComparison(studio: Studio) {
  const fixture = await chatFixture();
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  const surface = '[aria-label="Интерактивное сообщение"]';
  const modal = '[role="dialog"]';
  let replies = 0;
  try {
    await writeStyleComparisonAssets(fixture.folder);
    await fixture.send("Покажи три концепции", async ({ workspace, prompt }) => {
      const { status, output } = await publishCard(workspace, prompt, styleComparison);
      assert.equal(status, 0, output);
    });
    await fixture.waitForIdle();
    fixture.onNextTurn(async ({ prompt, emit }) => {
      assert.match(
        prompt,
        /Выбор: Студия \(studio\)\nАкцент: #4a80ff\nМатериал: assets\/reference.webp\nКомментарий: Больше воздуха\./i,
      );
      replies++;
      emit({
        type: "assistant_message",
        uuid: "choice",
        message: { content: "Получил оформление и пожелание." },
      });
    });

    await studio.check(
      "Style comparison shares local choices between chat and dialog",
      async (page) => {
        await openStudio(page, studio.origin);
        const key = `${surface} iframe[title="Атлас"]`;
        await page.waitForSelector(key, { visible: true });
        const originalDocument = await fixture.request(
          `/projects/${fixture.projectId}/brief/design`,
        );
        const evidence = process.env.BESTGEN_STYLE_EVIDENCE;
        await page.$eval(`${surface} [aria-label="Развернуть интерактивное сообщение"]`, (button) =>
          button.scrollIntoView({ block: "start" }),
        );
        if (evidence)
          await page.screenshot({
            path: join(evidence, "a2ui-style-panel.png") as `${string}.png`,
          });
        const overflow = await page.$eval(surface, (card) => {
          if (card.scrollWidth <= card.clientWidth + 1) return [];
          const { right } = card.getBoundingClientRect();
          return Array.from(card.querySelectorAll("*"))
            .filter((node) => node.getBoundingClientRect().right > right + 1)
            .slice(0, 10)
            .map((node) => [
              node.tagName,
              node.className.toString(),
              node.getBoundingClientRect().width,
            ]);
        });
        assert.deepEqual(overflow, []);
        assert.equal((await page.$$(surface + " iframe")).length, 3);
        const divider = 'input[type="range"][aria-label="Сравнение заставок"]';
        await page.focus(`${surface} ${divider}`);
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(
          (selector) =>
            (document.querySelector<HTMLInputElement>(selector)?.valueAsNumber ?? 0) > 50,
          {},
          `${surface} ${divider}`,
        );
        const split = await page.$eval(
          `${surface} ${divider}`,
          (thumb) => (thumb as HTMLInputElement).valueAsNumber,
        );
        await page.locator(`${surface} [aria-label="Открыть Атлас"]`).click();
        await page.waitForSelector(`${modal} iframe[title="Атлас"][sandbox=""]`, { visible: true });
        const frame = await (await page.$(`${modal} iframe[title="Атлас"]`))?.contentFrame();
        await frame?.waitForSelector("h1");
        assert.match(
          (await frame?.$eval("h1", (heading) => heading.textContent ?? "")) ?? "",
          /На краю моря/,
        );
        await page.locator('[aria-label="Закрыть просмотр макета"]').click();
        await page.locator(`${surface} [aria-label="Развернуть интерактивное сообщение"]`).click();
        await page.waitForSelector(`${modal} iframe[title="Атлас"]`, { visible: true });
        assert.equal(
          await page.$eval(
            `${modal} ${divider}`,
            (thumb) => (thumb as HTMLInputElement).valueAsNumber,
          ),
          split,
        );
        if (evidence)
          await page.screenshot({
            path: join(evidence, "a2ui-style-comparison.png") as `${string}.png`,
          });
        assert.equal(
          await page.$$eval(
            `${modal} figure`,
            (figures) =>
              new Set(figures.slice(0, 3).map((figure) => figure.getBoundingClientRect().top)).size,
          ),
          1,
        );
        const radio = `${modal} [role="radio"]`;
        await page.$$eval(radio, (options) => (options[1] as HTMLElement).focus());
        await page.keyboard.press("Space");
        assert.equal(
          await page.$$eval(radio, (options) => options[1]?.getAttribute("aria-checked")),
          "true",
        );
        await page.focus(`${modal} textarea[rows="2"]`);
        await page.keyboard.type("Больше воздуха.");
        await page.focus(`${modal} input[aria-label="Акцент, HEX"]`);
        await page.keyboard.down("Control");
        await page.keyboard.press("a");
        await page.keyboard.up("Control");
        await page.keyboard.type("#4a80ff");
        await page.keyboard.press("Enter");
        const material = `${modal} [role="combobox"][aria-label="Изображение"]`;
        await page.$eval(material, (el) => el.scrollIntoView({ block: "center" }));
        await page.locator(material).click();

        await page.waitForSelector(material + "[aria-expanded=true]", { timeout: 3000 });
        await page
          .locator(() =>
            Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((item) =>
              item.textContent?.includes("assets/reference.webp"),
            )!,
          )
          .click();
        await page.waitForSelector(`${modal} img[src^="blob:"]`, { visible: true });
        assert.match(
          await page.$eval(modal, (dialog) => dialog.textContent ?? ""),
          /Стиль ролика.*Основной/,
        );
        assert.equal(replies, 0);
        assert.deepEqual(
          await fixture.request(`/projects/${fixture.projectId}/brief/design`),
          originalDocument,
        );
        if (evidence)
          await page.screenshot({
            path: join(evidence, "a2ui-style-settings.png") as `${string}.png`,
          });

        await page.locator('[aria-label="Закрыть интерактивное сообщение"]').click();
        await fixture.waitForIdle();
        await page.goto("about:blank");
        await fixture.restart();
        await openStudio(page, studio.origin);
        await page.waitForFunction(
          (selector) =>
            document.querySelector<HTMLTextAreaElement>(`${selector} textarea[rows="2"]`)?.value ===
            "Больше воздуха.",
          {},
          surface,
        );
        assert.equal(
          await page.$eval(`${surface} input[aria-label="Акцент, HEX"]`, (input) =>
            input.value.toLowerCase(),
          ),
          "#4a80ff",
        );
        await page.waitForFunction(
          (selector) =>
            document.querySelector(selector)?.textContent?.includes("assets/reference.webp"),
          {},
          `${surface} [role="combobox"][aria-label="Изображение"]`,
        );
        await page.locator('[aria-label="Развернуть чат"]').click();
        const request = page.waitForResponse(
          (response) =>
            response.url().includes(`${chat}/interactive?`) &&
            response.request().method() === "POST",
        );
        await page
          .locator(`${surface} button[data-agent-confirm^="Продолжи с выбранной концепцией."]`)
          .click();
        const result = await request;
        assert.equal(result.status(), 202, await result.text());
        const completed = await fixture.waitForIdle();
        assert.equal(replies, 1, JSON.stringify(completed.messages.slice(-3)));
        await page.waitForFunction(() =>
          document
            .querySelector('[role="log"]')
            ?.textContent?.includes("Получил оформление и пожелание."),
        );
        await Bun.write(join(fixture.folder, "assets/atlas.html"), "<h1>Перезаписанный макет</h1>");
        await page.goto("about:blank");
        await fixture.restart();
        await openStudio(page, studio.origin);
        await page.waitForSelector(key, { visible: true });
        const restoredFrame = await (await page.$(key))?.contentFrame();
        assert.ok(restoredFrame);
        await restoredFrame.waitForSelector("h1");
        assert.equal(
          await restoredFrame.$eval("h1", (heading) => heading.textContent),
          "На краю моря",
        );
        assert.equal(replies, 1);
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(chat)) return;
          const method = request.method();
          return fixture.fetch(path + new URL(request.url()).search, {
            method,
            body: method === "POST" ? await request.fetchPostData() : undefined,
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    );
  } finally {
    await fixture.close();
  }
}
