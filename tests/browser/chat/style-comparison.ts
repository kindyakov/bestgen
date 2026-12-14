import assert from "node:assert/strict";
import { join } from "node:path";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { publishCard } from "../../../apps/server/test/interactive-card-fixture";
import {
  styleComparison,
  writeStyleComparisonAssets,
} from "../../../apps/server/test/style-comparison-fixture";
import type { Studio } from "../fixtures/studio";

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
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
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
        await page.locator(`${modal} label ::-p-text(Студия)`).click();
        await page.focus(`${modal} textarea`);
        await page.keyboard.type("Больше воздуха.");
        await page.focus(`${modal} input[aria-label="Акцент, HEX"]`);
        await page.keyboard.press("Control+a");
        await page.keyboard.type("#4a80ff");
        await page.keyboard.press("Enter");
        await page.locator(`${modal} [aria-label="Изображение"]`).click();
        await page
          .locator('::-p-aria([name="Вариант · assets/reference.webp"][role="option"])')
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
            path: join(evidence, "a2ui-style-comparison.png") as `${string}.png`,
          });

        await page.locator('[aria-label="Закрыть интерактивное сообщение"]').click();
        await page.waitForFunction(
          (selector) =>
            document.querySelector<HTMLTextAreaElement>(`${selector} textarea`)?.value ===
            "Больше воздуха.",
          {},
          surface,
        );
        await page.locator('[aria-label="Развернуть чат"]').click();
        await page.locator(`${surface} ::-p-aria([name="Отправить выбор"][role="button"])`).click();
        await page.waitForFunction(() =>
          document
            .querySelector('[role="log"]')
            ?.textContent?.includes("Получил оформление и пожелание."),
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
