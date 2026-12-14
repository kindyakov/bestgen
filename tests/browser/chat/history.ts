import assert from "node:assert/strict";
import type { Page } from "puppeteer-core";
import type { ChatMessage } from "../../../packages/workerdeck/src/chat";
import { chatImageFixture, idleChat } from "../fixtures/requests";
import { loader, transcript } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";
import { confirmTemplate } from "../projects/templates";

const search = 'input[aria-label="Поиск по чату"]';
const navigator = 'button[aria-label="Навигатор запросов"]';
const find = (label: string) => `button[aria-label="${label}"]`;
const waitForStudio = (page: Page) =>
  page.waitForSelector(loader, { hidden: true, timeout: 30_000 });
const mainHistory = Array.from({ length: 60 }, (_, index): ChatMessage => ({
  id: `message-${index}`,
  role: index % 2 === 0 ? "author" : "agent",
  text: `Монтажная запись ${index + 1}.\n\n${index < 2 ? "Точка перехода. " : ""}${"Содержание записи. ".repeat(12)}`,
}));

export async function checkChatHistory({ check, origin }: Studio) {
  await check(
    "Chat finds offscreen matches and navigates to filtered author requests",
    async (page) => {
      await page.setViewport({ width: 1060, height: 900 });
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await waitForStudio(page);
      await page.waitForSelector(navigator, { visible: true });
      const rail = await page.$eval(navigator, (button) => {
        const log = document.querySelector<HTMLElement>('[aria-label="История чата"]')!;
        return {
          markers: button.querySelectorAll("[data-request-id]").length,
          clearOfScrollbar:
            button.getBoundingClientRect().right <=
            log.getBoundingClientRect().left + log.clientWidth,
        };
      });
      assert.deepEqual(rail, {
        markers: mainHistory.filter((message) => message.role === "author").length,
        clearOfScrollbar: true,
      });
      await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
      await page.keyboard.down("Control");
      await page.keyboard.press("f");
      await page.keyboard.up("Control");
      assert.equal(await page.$(search), null);
      await page.focus(navigator);
      await page.keyboard.down("Control");
      await page.keyboard.press("f");
      await page.keyboard.up("Control");
      await page.locator(search).fill("точка перехода");
      const closesWithinChat = await page.$eval(find("Закрыть поиск"), (button) => {
        const chat = button.closest("[data-agent-chat]")?.getBoundingClientRect();
        const toolbar = button.parentElement?.getBoundingClientRect();
        return (
          !!chat &&
          !!toolbar &&
          chat.width <= 300 &&
          toolbar.left >= chat.left &&
          toolbar.right <= chat.right
        );
      });
      assert.equal(closesWithinChat, true, "Search controls should fit the narrow chat panel");
      const activeMatch = () =>
        page.evaluate(() => {
          const marker = CSS.highlights.get("bestgen-chat-active-match");
          return [...(marker ?? [])][0]?.startContainer.parentElement?.closest(
            "[data-search-message]",
          )?.textContent;
        });
      await page.waitForFunction(() => CSS.highlights.get("bestgen-chat-active-match")?.size === 1);
      assert.match((await activeMatch()) ?? "", /запись 1/);
      await page.waitForSelector(`${navigator} [data-request-id="message-0"][aria-current="true"]`);
      await page.keyboard.press("Enter");
      assert.match((await activeMatch()) ?? "", /запись 2/);
      await page.keyboard.down("Shift");
      await page.keyboard.press("Enter");
      await page.keyboard.up("Shift");
      assert.match((await activeMatch()) ?? "", /запись 1/);
      await page.keyboard.press("Escape");
      await page.waitForSelector(search, { hidden: true });
      assert.equal(
        await page.$eval(navigator, (element) => element === document.activeElement),
        true,
      );

      await page.keyboard.press("Enter");
      const filter = 'input[aria-label="Фильтр запросов"]';
      await page.waitForSelector('button[aria-label^="Запрос 1."][aria-current="true"]', {
        visible: true,
      });
      const dimmed = (open: boolean) =>
        page.waitForFunction(
          (open) => {
            const chat = document.querySelector("[data-agent-chat]")!;
            return getComputedStyle(chat, "::after").opacity === (open ? "1" : "0");
          },
          {},
          open,
        );
      await dimmed(true);
      await page.locator(filter).fill("без совпадений");
      await page.waitForFunction(() => document.body.textContent?.includes("Запросы не найдены"));
      await page.locator(filter).fill("Монтажная запись 17");
      const prompt = await page.waitForSelector('button[aria-label^="Запрос 9"]', {
        visible: true,
      });
      assert.ok(prompt);
      await prompt.click();
      await dimmed(false);
      await page.waitForSelector(
        `${navigator} [data-request-id="message-16"][aria-current="true"]`,
      );
      await page.waitForFunction(
        (selector) => {
          const viewport = document.querySelector(selector)?.parentElement?.getBoundingClientRect();
          const message = [...document.querySelectorAll(`${selector} [data-slot="message"]`)].find(
            (element) => element.textContent?.startsWith("Монтажная запись 17."),
          );
          const top = message?.getBoundingClientRect().top;
          return (
            top !== undefined &&
            viewport !== undefined &&
            top >= viewport.top &&
            top < viewport.bottom
          );
        },
        {},
        transcript,
      );
      assert.equal(
        await page.$eval(navigator, (element) => element === document.activeElement),
        true,
      );

      await page.setViewport({ width: 320, height: 900 });
      await page.$eval(navigator, (button) => {
        button.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "а",
            code: "KeyF",
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
          }),
        );
      });
      await page.locator(search).fill("такой фразы нет");
      assert.equal(
        await page.$eval(find("Закрыть поиск"), (button) => {
          const chat = button.closest("[data-agent-chat]")?.getBoundingClientRect();
          const toolbar = button.parentElement?.getBoundingClientRect();
          return !!chat && !!toolbar && toolbar.left >= chat.left && toolbar.right <= chat.right;
        }),
        true,
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(search, { hidden: true });
    },
    { chat: { ...idleChat, messages: mainHistory } },
  );

  let mainPath: string | undefined;
  const liveChat = { ...idleChat, messages: mainHistory.slice(), streamingText: "" };
  await check(
    "Chat preserves its reading position and tracks new messages across variants and streaming updates",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(navigator, { visible: true });
      await waitForStudio(page);
      const scroller = `[aria-label="История чата"]`;
      const latest = find("К последнему сообщению");
      const unread = (count: number) => find(`К непрочитанным сообщениям, новых: ${count}`);
      await page.$eval(scroller, (element) => {
        element.scrollTop = 500;
      });
      await page.waitForSelector(latest, { visible: true });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(navigator, { visible: true });
      await waitForStudio(page);
      assert.equal(await page.$eval(scroller, (element) => element.scrollTop), 500);

      await page.locator(find("Создать вариант")).click();
      const variantDialog =
        '[role="dialog"][data-open]:has(input[placeholder="Например, короткая версия"])';
      await page.locator(`${variantDialog} input`).fill("Соседний вариант");
      await page.locator(`${variantDialog} ${find("Выбрать шаблон")}`).click();
      await page.locator(find("Цифры")).click();
      await confirmTemplate(page);
      await page.locator(`${variantDialog} button[type="submit"]`).click();
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.includes("Переписка другого варианта"),
        {},
        transcript,
      );
      assert.equal(await page.$eval(scroller, (element) => element.scrollTop), 0);
      assert.doesNotMatch(
        await page.$eval(transcript, (element) => element.textContent ?? ""),
        /Монтажная запись/,
      );
      await waitForStudio(page);
      await page.locator('header button[title="Основной"]').click();
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("Монтажная запись"),
        {},
        transcript,
      );
      assert.equal(await page.$eval(scroller, (element) => element.scrollTop), 500);

      liveChat.running = true;
      liveChat.streamingText = "Потоковый ответ";
      await page.waitForSelector(unread(1), { visible: true });
      liveChat.streamingText = "Потоковый ответ дополнился";
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.includes("Потоковый ответ дополнился"),
        {},
        transcript,
      );
      assert.equal(await page.$eval(scroller, (element) => element.scrollTop), 500);
      assert.ok(await page.$(unread(1)));
      const response = "Первое непрочитанное";
      liveChat.messages.push(
        {
          id: "final",
          role: "agent",
          text: `${response}.\n\n${"Подробности результата. ".repeat(120)}`,
        },
        { id: "newest", role: "agent", text: "Последнее сообщение" },
      );
      liveChat.streamingText = "";
      liveChat.running = false;
      await page.locator(unread(2)).click();
      await page.waitForFunction(
        (selector, text) => {
          const viewport = document.querySelector(selector)?.getBoundingClientRect();
          const first = [...document.querySelectorAll(`${selector} [data-slot="message"]`)]
            .find((element) => element.textContent?.startsWith(text))
            ?.getBoundingClientRect();
          return !!viewport && !!first && first.top >= viewport.top && first.top < viewport.bottom;
        },
        {},
        scroller,
        response,
      );
      await page.waitForSelector(unread(1), { visible: true });
      await page.locator(latest).click();
      await page.waitForSelector(latest, { hidden: true });
      assert.equal(await page.$(unread(1)), null);
      await page.goto("about:blank");
      liveChat.messages.push(
        {
          id: "missed-start",
          role: "agent",
          text: "Начало ответа после закрытия чата. ".repeat(120),
        },
        { id: "missed-end", role: "agent", text: "Конец ответа после закрытия чата." },
      );
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(unread(2), { visible: true });
      await waitForStudio(page);
      await page.locator(unread(2)).click();
      await page.waitForSelector(unread(1), { visible: true });
      await page.locator(latest).click();
      await page.waitForSelector(latest, { hidden: true });

      const setHidden = (hidden: boolean) =>
        page.evaluate((value) => {
          Object.defineProperty(document, "hidden", { configurable: true, value });
          document.dispatchEvent(new Event("visibilitychange"));
        }, hidden);
      await setHidden(true);
      const beforeHidden = await page.$eval(scroller, (element) => element.scrollTop);
      const hiddenMessage = "Сообщение в скрытой вкладке";
      liveChat.messages.push({ id: "hidden", role: "agent", text: hiddenMessage });
      await page.waitForFunction(
        (selector, text) => document.querySelector(selector)?.textContent?.includes(text),
        {},
        transcript,
        hiddenMessage,
      );
      assert.equal(await page.$eval(scroller, (element) => element.scrollTop), beforeHidden);
      await setHidden(false);
      await page.waitForSelector(unread(1), { visible: true });
      await page.locator(latest).click();
      await page.waitForSelector(latest, { hidden: true });

      const activeMessage = "Ответ в активной вкладке";
      liveChat.messages.push({ id: "active", role: "agent", text: activeMessage });
      await page.waitForFunction(
        (selector, text) => {
          const viewport = document.querySelector(selector);
          return (
            !!viewport &&
            viewport.textContent?.includes(text) &&
            viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 2
          );
        },
        {},
        scroller,
        activeMessage,
      );
      assert.equal(await page.$(unread(1)), null);
    },
    {
      desktopUpdate: {
        installedVersion: "0.1.0",
        respond: () => Response.json({ status: "disabled" }),
      },
      chatForPath(path) {
        if (!path.endsWith("/chat/codex")) return;
        mainPath ??= path;
        return path === mainPath
          ? liveChat
          : {
              ...idleChat,
              messages: [
                { id: "another-chat", role: "author", text: "Переписка другого варианта" },
              ],
            };
      },
    },
  );

  await check(
    "Chat preserves its position when expansion fits history and remembers a seen streaming reply",
    async (page) => {
      await page.setViewport({ width: 1060, height: 900 });
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(navigator, { visible: true });
      await waitForStudio(page);
      const scroller = '[aria-label="История чата"]';
      const latest = find("К последнему сообщению");
      const at = (top: number) =>
        page.waitForFunction(
          (selector, offset) => document.querySelector(selector)?.scrollTop === offset,
          {},
          scroller,
          top,
        );
      await page.waitForFunction(
        (selector) => {
          const element = document.querySelector(selector);
          return (
            !!element &&
            element.scrollTop > 100 &&
            element.scrollHeight - element.clientHeight - element.scrollTop < 2
          );
        },
        {},
        scroller,
      );
      await page.$eval(scroller, (element) => {
        element.scrollTop = 100;
      });
      await page.waitForSelector(latest, { visible: true });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(navigator, { visible: true });
      await waitForStudio(page);
      await at(100);
      assert.equal(await page.$('button[aria-label^="К непрочитанным сообщениям"]'), null);

      await page.locator(find("Развернуть чат")).click();
      await page.waitForFunction(
        (selector) => {
          const element = document.querySelector(selector);
          return (
            !!element && element.clientWidth > 900 && element.clientHeight === element.scrollHeight
          );
        },
        {},
        scroller,
      );
      await at(0);
      await page.locator(find("Свернуть чат")).click();
      await at(100);
    },
    {
      chat: {
        ...idleChat,
        messages: [
          { id: "expand-author", role: "author", text: "Разберём монтажную сцену." },
          { id: "expand-agent", role: "agent", text: "Содержание записи. ".repeat(76) },
        ],
        running: true,
        streamingText: "Часть уже прочитанного ответа.",
      },
    },
  );

  await check(
    "Chat copies author text, agent text and code and reports clipboard rejection",
    async (page) => {
      const copied: string[] = [];
      await page.exposeFunction("receiveChatCopy", (value: string) => copied.push(value));
      await page.evaluateOnNewDocument(() => {
        const receive = (
          window as typeof window & { receiveChatCopy: (value: string) => Promise<void> }
        ).receiveChatCopy;
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: receive },
        });
      });
      const author = "Первая строка\nВторая строка";
      const code = "if (visible) {\n\n  render();\n\tlisten();\n}";
      const agent = `Результат\n\n\`\`\`js\n${code}\n\`\`\`\n\nЗавершено`;
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const copy = `${transcript} ${find("Копировать сообщение")}`;
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 2,
        {},
        copy,
      );
      await waitForStudio(page);
      const [copyAuthor, copyAgent] = await page.$$(copy);
      assert.ok(copyAuthor && copyAgent);
      await copyAuthor.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () =>
          document.querySelector('[role="status"]') !== null &&
          document.body.textContent?.includes("Скопировано"),
      );
      await copyAgent.click();
      await page.locator(find("Копировать код")).click();
      await page.waitForFunction(() =>
        document
          .querySelector('[data-search-message="agent"] [role="status"]')
          ?.textContent?.includes("Скопировано"),
      );
      assert.deepEqual(copied, [author, agent, code]);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async () => {
              throw new Error("denied");
            },
          },
        });
        document.execCommand = () => false;
      });
      await copyAgent.click();
      await page.waitForFunction(() =>
        document.querySelector('[role="alert"]')?.textContent?.includes("Не удалось скопировать"),
      );
    },
    {
      chat: {
        ...idleChat,
        messages: [
          { id: "author", role: "author", text: "Первая строка\nВторая строка" },
          {
            id: "agent",
            role: "agent",
            text: "Результат\n\n```js\nif (visible) {\n\n  render();\n\tlisten();\n}\n```\n\nЗавершено",
          },
        ],
      },
    },
  );

  let largeImage: Buffer | undefined;
  await check(
    "Chat views and zooms images, handles a missing image, and restores focus",
    async (page) => {
      const base64 = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 2800;
        canvas.height = 1800;
        const paint = canvas.getContext("2d")!;
        paint.fillStyle = "#183049";
        paint.fillRect(0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/png").split(",")[1]!;
      });
      largeImage = Buffer.from(base64, "base64");
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const first = find("Открыть изображение сцена.png");
      await page.waitForSelector(first, { visible: true });
      await waitForStudio(page);
      const log = '[aria-label="История чата"]';
      const scrollTop = await page.$eval(log, (element) => element.scrollTop);
      await page.locator(first).click();
      const image = '[role="dialog"] img[alt="сцена.png"]';
      await page.waitForFunction(
        (selector) => document.querySelector<HTMLImageElement>(selector)?.naturalWidth === 2800,
        {},
        image,
      );
      const width = await page.$eval(image, (element) => element.getBoundingClientRect().width);
      await page.locator(find("Увеличить изображение")).click();
      await page.waitForFunction(
        (selector, initial) =>
          (document.querySelector(selector)?.getBoundingClientRect().width ?? 0) > initial,
        {},
        image,
        width,
      );
      await page.locator(find("Следующее изображение")).click();
      await page.waitForFunction(() =>
        document
          .querySelector('[role="dialog"] [role="alert"]')
          ?.textContent?.includes("Изображение недоступно"),
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      assert.equal(await page.$eval(first, (element) => element === document.activeElement), true);
      await page.locator(first).click();
      await page.locator(find("Закрыть изображение")).click();
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      assert.equal(await page.$eval(log, (element) => element.scrollTop), scrollTop);
    },
    {
      chatForPath(path) {
        if (largeImage && path.endsWith(`/images/${chatImageFixture}`)) {
          return new Response(new Uint8Array(largeImage), {
            headers: { "Content-Type": "image/png" },
          });
        }
      },
      chat: {
        ...idleChat,
        messages: [
          {
            id: "images",
            role: "author",
            text: "Кадры",
            attachments: [
              { name: "сцена.png", imageId: chatImageFixture },
              { name: "удалено.png", imageId: "missing.png" },
            ],
          },
        ],
      },
    },
  );
}
