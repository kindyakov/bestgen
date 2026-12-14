import assert from "node:assert/strict";
import { fixturePng, idleChat } from "../fixtures/requests";
import { loader, transcript } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";

export async function checkChatComposer({ check, origin }: Studio) {
  await check(
    "Chat accepts a partial file drop and previews the draft",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector('button[aria-label="Model"]', { visible: true });
      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      await page.locator(composer).fill("Сохранить текст");
      await page.waitForSelector(transcript);
      await page.$eval(transcript, (element) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["x"], "drag.png", { type: "image/png" }));
        element.dispatchEvent(
          new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: transfer }),
        );
      });
      await page.waitForFunction(() => document.body.textContent?.includes("Отпустите файлы"));
      await page.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
      await page.waitForFunction(() => !document.body.textContent?.includes("Отпустите файлы"));
      await page.$eval(
        transcript,
        (element, bytes) => {
          const transfer = new DataTransfer();
          const file = new File([new Uint8Array(bytes)], "кадр.png", { type: "image/png" });
          transfer.items.add(file);
          transfer.items.add(file);
          transfer.items.add(new File(["text"], "текст.txt", { type: "text/plain" }));
          for (const type of ["dragenter", "dragover", "drop"])
            element.dispatchEvent(
              new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
            );
        },
        Array.from(fixturePng),
      );
      const imageButton = 'button[aria-label="Открыть изображение кадр.png"]';
      await page.waitForSelector(imageButton, { visible: true });
      assert.match(
        await page.$eval('[role="alert"]', (element) => element.textContent ?? ""),
        /текст.txt/,
      );
      assert.match(
        await page.$eval('[role="alert"]', (element) => element.textContent ?? ""),
        /уже прикреплён/,
      );
      await page.locator(imageButton).click();
      await page.waitForSelector('[role="dialog"] img[alt="кадр.png"]', { visible: true });
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      assert.equal(await page.$eval(composer, (element) => element.textContent), "Сохранить текст");
      assert.ok(await page.$(imageButton));
    },
    { chat: { ...idleChat, contextUsage: { totalTokens: 1, maxTokens: 100 } } },
  );

  await check(
    "Chat command suggestions insert without sending",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector('header button[title="Основной"][aria-pressed="true"]');
      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      let sent = false;
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname.endsWith("/chat/codex/send")
        )
          sent = true;
      });
      await page.locator(composer).click();
      await page.keyboard.type("/rev");
      await page.waitForFunction(() => document.body.textContent?.includes("/review"));
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("/review"),
        {},
        composer,
      );
      await page.locator(composer).fill("before  after");
      await page.keyboard.press("Home");
      for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight");
      await page.keyboard.type("@index");
      await page.waitForFunction(() => document.body.textContent?.includes("index.html"));
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.includes("before @index.html  after"),
        {},
        composer,
      );
      await page.locator(composer).fill("");
      await page.keyboard.type("$mot");
      await page.waitForFunction(() => document.body.textContent?.includes("$motion"));
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("$motion"),
        {},
        composer,
      );
      await page.locator(composer).fill("");
      await page.keyboard.type("$missing");
      await page.waitForFunction(() => document.body.textContent?.includes("Навыки не найдены"));
      await page.keyboard.press("Escape");
      assert.match(await page.$eval(composer, (element) => element.textContent ?? ""), /^\$/);
      assert.equal(sent, false);
    },
    {
      chat: { ...idleChat, contextUsage: { totalTokens: 1, maxTokens: 100 } },
      desktopUpdate: {
        installedVersion: "0.1.0",
        respond: () => Response.json({ status: "disabled" }),
      },
    },
  );

  await check(
    "Changing variants closes suggestions and restores each draft",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector('header button[title="Основной"][aria-pressed="true"]');
      await page.waitForSelector('button[aria-label="Model"]', { visible: true });
      await page.locator('button[aria-label="Создать вариант"]').click();
      await page.locator('input[placeholder="Например, короткая версия"]').fill("Второй");
      await page.locator('[role="dialog"] button[type="submit"]').click();
      await page.waitForSelector('header button[title="Второй"][aria-pressed="true"]');
      await page.locator('header button[title="Основной"]').click();
      await page.waitForSelector('header button[title="Основной"][aria-pressed="true"]');
      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      await page.waitForSelector(composer);
      await page.locator(composer).fill("$mot");
      await page.waitForFunction(() => document.body.textContent?.includes("$motion"));
      await page.locator('header button[title="Второй"]').click();
      await page.waitForSelector('header button[title="Второй"][aria-pressed="true"]');
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent === "",
        {},
        composer,
      );
      await page.locator('header button[title="Основной"]').click();
      await page.waitForSelector('header button[title="Основной"][aria-pressed="true"]');
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent === "$mot",
        {},
        composer,
      );
    },
    { chat: { ...idleChat, contextUsage: { totalTokens: 1, maxTokens: 100 } } },
  );
}
