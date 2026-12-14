import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import type { ElementHandle, Page } from "puppeteer-core";
import { idleChat } from "../fixtures/requests";
import { loader } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";

const composer = '[aria-label="Сообщение агенту"][contenteditable]';
const strip = 'section[aria-label="Субагенты Codex"]';
const freeAnswer = 'textarea[data-slot="textarea"]';
const menuItem = '[role="menuitem"]';
const clear = "Очистить контекст";
const question = "Codex ждёт ответа";
const dialog = '[role="alertdialog"]';
const actionTrigger = 'button[aria-label="Добавить действие"]';

async function waitForText(page: Page, selector: string, text: string) {
  const found = await page.waitForFunction(
    (selector, text) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
        (element) => element.textContent?.includes(text) && element.checkVisibility(),
      ),
    {},
    selector,
    text,
  );
  const element = found.asElement();
  assert.ok(element);
  return element as ElementHandle<HTMLElement>;
}

export async function checkChatCodexInteractions({ check, origin, folder }: Studio) {
  for (const desktop of [false, true]) {
    let activePath: string | undefined;
    let answersSent = 0;
    let clearAttempts = 0;
    let clears = 0;
    let questionPending = true;
    let contextCleared = false;
    const turn = "codex-fixture-turn";
    const variantName = desktop ? "Проверка Codex Desktop" : "Проверка Codex";

    await check(
      `Codex questions, subagents and context in ${desktop ? "Desktop integration mode" : "browser"}`,
      async (page) => {
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(loader, { hidden: true });
        await waitForText(page, "h3", question);
        await page.waitForSelector(strip, { visible: true });
        assert.match(await page.$eval(strip, (region) => region.textContent ?? ""), /В работе/);

        await page.locator(actionTrigger).click();
        const disabled = await waitForText(page, menuItem, clear);
        assert.ok(
          await disabled?.evaluate(
            (item) =>
              item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true",
          ),
        );
        await page.keyboard.press("Escape");

        await (await waitForText(page, "label", "Сдержанно")).click();
        const reply = await page.waitForSelector(freeAnswer, { visible: true });
        assert.ok(reply);
        await reply.focus();
        await page.keyboard.type("Старт");
        await (await waitForText(page, "label", "Логотип")).click();
        await (await waitForText(page, "label", "Подложка")).click();
        await page.locator('button[aria-label="Создать вариант"]').click();
        await page.locator('input[placeholder="Например, короткая версия"]').fill(variantName);
        await page.locator('[role="dialog"] button[type="submit"]').click();
        await page.waitForSelector('[role="dialog"]', { hidden: true });
        await page.waitForSelector(`header button[title="${variantName}"][aria-pressed="true"]`);
        await page.waitForSelector(composer);
        assert.equal(await page.$(freeAnswer), null);
        await page.locator('header button[title="Основной"]').click();
        await waitForText(page, "h3", question);
        assert.equal(await page.$eval(freeAnswer, (element) => element.value), "Старт");
        const answer = 'button[data-agent-confirm^="Отправляет уточнение"]';
        await page.waitForFunction(
          (selector) => {
            const button = document.querySelector<HTMLButtonElement>(selector);
            if (!button || button.disabled) return false;
            button.scrollIntoView({ block: "nearest" });
            const { x, y, width, height } = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          },
          {},
          answer,
        );
        await page.locator(answer).click();
        await waitForText(page, '[role="alert"]', "Ответ временно недоступен");
        assert.equal(await page.$eval(freeAnswer, (element) => element.value), "Старт");
        await page.$eval(answer, (element: HTMLButtonElement) => {
          element.click();
          element.click();
        });
        await page.waitForFunction(
          (question) =>
            !Array.from(document.querySelectorAll("h3")).some((heading) =>
              heading.textContent?.includes(question),
            ),
          {},
          question,
        );
        assert.equal(answersSent, 2, "one failed and one confirmed delivery");
        await (await waitForText(page, `${strip} button`, "Монтаж")).click();
        await waitForText(page, `${strip} p`, "Стыки проверены");
        assert.match(await page.$eval(strip, (region) => region.textContent ?? ""), /Ошибка/);

        await page.locator(composer).fill("Черновик варианта");
        const openClear = async () => {
          await page.locator(actionTrigger).click();
          await (await waitForText(page, menuItem, clear)).click();
          await page.waitForSelector(dialog, { visible: true });
        };
        const checkReturnedFocus = () =>
          page.waitForFunction(
            (selector) => document.activeElement?.matches(selector),
            {},
            actionTrigger,
          );
        await openClear();
        assert.match(
          await page.$eval(dialog, (dialog) => dialog.textContent ?? ""),
          /Сообщения .*останутся видны/,
        );
        await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Отмена");
        await page.keyboard.press("Escape");
        await page.waitForSelector(dialog, { hidden: true });
        await checkReturnedFocus();
        await openClear();
        await (await waitForText(page, `${dialog} button`, "Отмена")).click();
        await page.waitForSelector(dialog, { hidden: true });
        await checkReturnedFocus();
        assert.equal(clears, 0);
        await openClear();
        await (await waitForText(page, `${dialog} button`, "Подтвердить очистку")).click();
        await waitForText(page, `${dialog} [role="alert"]`, "Очистка временно недоступна");
        assert.equal(clears, 0);
        await (await waitForText(page, `${dialog} button`, "Подтвердить очистку")).click();
        await page.waitForSelector(dialog, { hidden: true });
        await checkReturnedFocus();
        assert.equal(clears, 1);
        await page.waitForFunction(() =>
          document
            .querySelector('[aria-label="Чат с агентом"]')
            ?.textContent?.includes("Проверь монтаж"),
        );
        assert.equal(
          await page.$eval(composer, (element) => element.textContent),
          "Черновик варианта",
        );

        await page.locator(`header button[title="${variantName}"]`).click();
        await page.waitForSelector(`header button[title="${variantName}"][aria-pressed="true"]`);
        await page.waitForFunction(
          (field, agents) =>
            document.querySelector(field)?.textContent === "" && !document.querySelector(agents),
          {},
          composer,
          strip,
        );
        await page.locator(actionTrigger).click();
        await page.waitForSelector('[role="menu"]', { visible: true });
        assert.equal(
          await page.$eval(
            '[role="menu"]',
            (menu, clear) => menu.textContent?.includes(clear),
            clear,
          ),
          false,
        );
        await page.keyboard.press("Escape");
        await page.locator('header button[title="Основной"]').click();
        await page.waitForSelector(strip, { visible: true });
        await page.waitForFunction(
          (field) => document.querySelector(field)?.textContent === "Черновик варианта",
          {},
          composer,
        );
        assert.equal((await page.$$(strip)).length, 1);
      },
      {
        freshFolder: await mkdtemp(`${folder}-codex-`),
        restoreFolder: true,
        ...(desktop && {
          desktopUpdate: {
            installedVersion: "0.1.0",
            respond: () => Response.json({ status: "disabled" }),
          },
        }),
        async chatForPath(path, request) {
          const base = path.split("/").slice(0, 5).join("/");
          if (!path.includes("/chat/codex")) return;
          activePath ??= base;
          const main = base === activePath;
          if (path.endsWith("/options")) {
            return Response.json({
              models: [],
              accepts: [],
              reasoningEfforts: [],
              skills: [],
              clearContext: main,
              ...(main && !contextCleared && { contextUsage: { totalTokens: 10, maxTokens: 100 } }),
            });
          }
          if (!main) return idleChat;
          function state(): typeof idleChat {
            return {
              available: true,
              running: questionPending,
              messages: [
                { id: "codex-fixture-prompt", role: "author", text: "Проверь монтаж", turn },
              ],
              ...(questionPending && {
                question: {
                  id: "question-1",
                  questions: [
                    { question: "Как оформить?", options: [{ label: "Сдержанно" }] },
                    { question: "Какой заголовок?", options: [] },
                    {
                      question: "Что добавить?",
                      options: [{ label: "Логотип" }, { label: "Подложка" }],
                      multiSelect: true,
                    },
                  ],
                },
              }),
              subagents: [
                {
                  id: "a",
                  turn,
                  name: "Монтаж",
                  status: questionPending ? "running" : "done",
                  result: questionPending ? undefined : "Стыки проверены",
                },
                { id: "b", turn, name: "Аудио", status: "failed", result: "Запись не читается" },
              ],
              ...(!contextCleared && { contextUsage: { totalTokens: 10, maxTokens: 100 } }),
            };
          }
          if (path.endsWith("/question")) {
            const body = JSON.parse((await request.fetchPostData()) ?? "{}");
            assert.deepEqual(body, {
              requestId: "question-1",
              answers: [["Сдержанно"], ["Старт"], ["Логотип", "Подложка"]],
            });
            answersSent++;
            if (answersSent === 1)
              return Response.json({ message: "Ответ временно недоступен" }, { status: 422 });
            questionPending = false;
            return Response.json({ ok: true });
          }
          if (path.endsWith("/clear")) {
            assert.equal(questionPending, false);
            assert.deepEqual(JSON.parse((await request.fetchPostData()) ?? "{}"), {});
            if (++clearAttempts === 1)
              return Response.json({ message: "Очистка временно недоступна" }, { status: 422 });
            clears++;
            contextCleared = true;
            return Response.json(state());
          }
          return state();
        },
      },
    );
  }
}
