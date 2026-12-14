import assert from "node:assert/strict";
import type { ChatState } from "../../../packages/workerdeck/src/chat";
import { holdRequest, idleChat, chatImageFixture } from "../fixtures/requests";
import type { Studio } from "../fixtures/studio";

import {
  loader,
  preview,
  play,
  backdrop,
  transcript,
  fullscreenTable,
} from "../fixtures/selectors";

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

export async function checkConversation({ check, origin }: Studio) {
  await check(
    "Chat previews image attachments and shows context next to the model",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const thumbnail = `${transcript} button[aria-label="Открыть изображение кадр 01.png"]`;
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
        {},
        `${thumbnail} img`,
      );
      await page.locator(thumbnail).click();
      const image = '[role="dialog"] img[alt="кадр 01.png"]';
      await page.waitForSelector(image, { visible: true });
      await page.keyboard.press("Escape");
      await page.waitForSelector(image, { hidden: true });
      assert.match(
        await page.$eval(transcript, (element) => element.textContent ?? ""),
        /Вложения: старый.png/,
      );

      const meter = '[role="meter"][aria-label="Заполненность контекста"]';
      await page.waitForSelector(meter, { visible: true });
      const status = await page.$eval(meter, (element) => ({
        text: element.textContent,
        used: element.getAttribute("aria-valuenow"),
        limit: element.getAttribute("aria-valuemax"),
        group: element.parentElement?.textContent,
      }));
      assert.equal(status.text, "42%");
      assert.equal(status.used, "42000");
      assert.equal(status.limit, "100000");
      assert.match(status.group ?? "", /Тестовая модель/);

      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      const draft = "Собери новую монтажную сцену. ".repeat(24).trim();
      await page.locator(composer).fill(draft);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        (selector, text) => document.querySelector(selector)?.textContent === text,
        {},
        composer,
        draft,
      );

      const model = 'button[aria-label="Model"]';
      await page.locator(model).click();
      await page
        .locator(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
            (option) => option.textContent?.trim() === "Вторая тестовая модель",
          ),
        )
        .filter((option): option is HTMLElement => option instanceof HTMLElement)
        .click();
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.trim() === "Вторая тестовая модель",
        {},
        model,
      );
      assert.equal(await page.$(meter), null, "The previous model's context should be hidden");

      const sending = page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname.endsWith("/chat/codex/send"),
      );
      await page.locator(composer).fill("Следующий запрос");
      await page.locator('button[aria-label="Отправить"]').click();
      const request = await sending;
      assert.equal(
        JSON.parse((await request.fetchPostData()) ?? "{}").model,
        "fixture-alternative",
      );
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent === "",
        {},
        composer,
      );
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(composer);
      assert.equal(await page.$eval(composer, (element) => element.textContent), "");
    },
    {
      chat: {
        ...idleChat,
        contextUsage: { totalTokens: 42000, maxTokens: 100000, model: "fixture-model" },
        messages: [
          {
            id: "legacy-image",
            role: "author",
            text: "Старый кадр",
            attachmentNames: ["старый.png"],
          },
          {
            id: "image",
            role: "author",
            text: "Новый кадр",
            attachments: [{ name: "кадр 01.png", imageId: chatImageFixture }],
          },
        ],
      },
    },
  );

  const delayedLongChatPreview = holdRequest();
  await check(
    "Long chat scrolls and opens grouped calls and a fullscreen table",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const groups = `${transcript} [data-tool-run]`;
      const card = '[data-slot="tool-call"]';
      try {
        await page.waitForFunction(
          (selector) => document.querySelectorAll(selector).length === 20,
          {},
          groups,
        );
        assert.equal(await page.$(play), null, "The preview response is still held");
      } finally {
        delayedLongChatPreview.release();
      }
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(play).click();
      await page.waitForFunction(
        (selector) => {
          const player = document.querySelector(selector) as
            (HTMLElement & { currentTime: number }) | null;
          return (player?.currentTime ?? 0) > 0;
        },
        {},
        `${preview} hyperframes-player:not([inert])`,
      );
      await page.locator(`${preview} button[aria-label="Пауза"]`).click();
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
    {
      chat: historyFixture(),
      gates: { open: Promise.resolve(), preview: delayedLongChatPreview.wait },
    },
  );
}
