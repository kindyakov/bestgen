import assert from "node:assert/strict";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { publishCard } from "../../../apps/server/test/interactive-card-fixture";
import type { Studio } from "../fixtures/studio";

export async function checkChatInteractive(studio: Studio) {
  const fixture = await chatFixture();
  const surface = '[aria-label="Интерактивное сообщение"]';
  const chat = "/projects/" + fixture.projectId + "/chat/codex";
  const reply = "Получил карту и пожелание.";
  let messagesSent = 0;
  try {
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      assert.match(prompt, /Покажи выбор оформления/);
      const result = await publishCard(workspace, prompt);
      assert.equal(result.status, 0, result.output);
      fixture.onNextTurn(async ({ prompt: followup, emit }) => {
        messagesSent++;
        assert.match(
          followup,
          /Продолжи с выбранной концепцией\.\nВыбор: Карта \(map\)\nКомментарий: Крупнее заголовки\./,
        );
        emit({ type: "assistant_message", uuid: "answer", message: { content: reply } });
      });
    });
    await studio.check(
      "Codex card fits both chat layouts and accepts a keyboard reply",
      async (page) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        const compose = '[aria-label="Сообщение агенту"][contenteditable]';
        await page.locator(compose).click();
        await page.keyboard.type("Покажи выбор оформления");
        await page.locator('button[aria-label="Отправить"]').click();
        const radio = `${surface} [role="radio"]`;
        const textarea = `${surface} textarea`;
        await page.waitForSelector(radio, { visible: true }).catch(async (cause: unknown) => {
          throw new Error(
            JSON.stringify({
              errors,
              card: await page.$eval(surface, (card) => card.outerHTML).catch(() => undefined),
              chat: (await fixture.chat()).messages,
            }),
            { cause },
          );
        });
        const send = `${surface} button[data-slot="button"]`;
        await page.waitForFunction(
          (selector) => Boolean(document.querySelector<HTMLButtonElement>(selector)?.disabled),
          {},
          send,
        );
        const fit = () =>
          page.$eval(surface, (card) => {
            const transcript = card.closest('[role="log"]')!;
            return (
              card.scrollWidth <= card.clientWidth + 1 &&
              card.getBoundingClientRect().right <= transcript.getBoundingClientRect().right
            );
          });
        assert.equal(await fit(), true);
        await page.click('[aria-label="Светлая тема"]');
        await page.waitForSelector('html[data-theme="light"]');
        assert.equal(await fit(), true);
        await page.click('[aria-label="Развернуть чат"]');
        assert.equal(await fit(), true);
        await page.locator('[aria-label="Свернуть чат"]').click();
        await page.locator('[aria-label="Тёмная тема"]').click();
        await page.waitForSelector('html[data-theme="dark"]');
        await page.locator('[aria-label="Развернуть чат"]').click();
        assert.equal(await fit(), true);
        await page.locator(radio).wait();
        await page.focus(radio);
        await page.keyboard.press("Space");
        await page.keyboard.press("ArrowDown");
        await page.waitForFunction(
          (selector) =>
            document.querySelectorAll(selector)[1]?.getAttribute("aria-checked") === "true",
          {},
          radio,
        );
        await page.keyboard.press("Tab");
        assert.equal(await page.$eval(textarea, (input) => input === document.activeElement), true);
        await page.keyboard.type("Крупнее заголовки.");
        assert.equal(messagesSent, 0);
        assert.match(
          await page.$eval(surface, (card) => card.textContent ?? ""),
          /Выбор: Карта \(map\)/,
        );
        await page.keyboard.press("Tab");
        assert.equal(await page.$eval(send, (button) => button === document.activeElement), true);
        await page.keyboard.press("Enter");
        await page
          .waitForFunction(
            (text) => document.querySelector('[role="log"]')?.textContent?.includes(text),
            {},
            reply,
          )
          .catch(async (cause: unknown) => {
            throw new Error(
              JSON.stringify({
                errors,
                card: await page.$eval(surface, (card) => card.textContent),
                chat: (await fixture.chat()).messages,
              }),
              { cause },
            );
          });
        assert.equal(messagesSent, 1);
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("Ответ отправлен"),
          {},
          surface,
        );
        assert.equal(await page.$(send), null);
        await page.waitForFunction(
          (selector) =>
            document.querySelector(selector + ' [role="status"]') === document.activeElement,
          {},
          surface,
        );
        assert.deepEqual(errors, []);
        await page.reload();
        await page.waitForFunction(
          (selector) =>
            document.querySelector(selector)?.textContent?.includes("Крупнее заголовки."),
          {},
          surface,
        );
        assert.equal(await page.$(send), null);
        assert.equal(messagesSent, 1);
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
