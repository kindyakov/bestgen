import assert from "node:assert/strict";
import { fixturePng, idleChat } from "../fixtures/requests";
import { loader, transcript } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";

export async function checkChatCommands({ check, origin }: Studio) {
  const previous = { id: "previous", role: "author" as const, text: "Предыдущий запрос" };
  const slashChat = {
    ...idleChat,
    contextUsage: { totalTokens: 25, maxTokens: 100 },
    messages: [previous],
  };
  let compactId: string | undefined;
  let compactFinished = false;
  let compactInterrupted = false;
  let cleared = false;
  let resumedChat: (typeof slashChat)["messages"] | undefined;
  await check(
    "Codex slash commands use chat actions without sending a prompt",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      const send = 'button[aria-label="Отправить"]';
      async function typePrompt(text: string) {
        await page.locator(composer).click();
        const modifier = process.platform === "darwin" ? "Meta" : "Control";
        await page.keyboard.down(modifier);
        await page.keyboard.press("a");
        await page.keyboard.up(modifier);
        await page.keyboard.type(text);
      }
      await page.waitForSelector('button[aria-label="Model"]', { visible: true });
      await typePrompt("/compact");
      await page.locator(send).click();
      await page.waitForFunction(() =>
        document.querySelector('[role="status"][title="Сжимаем контекст Codex…"]'),
      );
      const stop = 'button[aria-label="Остановить агента"]';
      await page.waitForSelector(stop, { visible: true });
      assert.equal(await page.$eval(composer, (element) => element.textContent), "/compact");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector(stop, { visible: true });
      assert.equal(await page.$eval(composer, (element) => element.textContent), "/compact");
      const interrupted = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/interrupt"),
      );
      await page.locator(stop).click();
      await interrupted;
      await typePrompt("Уточнённая задача");
      compactFinished = true;
      await page.waitForFunction(() =>
        document.body.textContent?.includes("Сжатие контекста остановлено."),
      );
      assert.equal(compactInterrupted, true);
      assert.equal(
        await page.$eval(composer, (element) => element.textContent),
        "Уточнённая задача",
      );
      assert.match(compactId ?? "", /^[0-9a-f-]{36}$/);
      compactId = undefined;
      await typePrompt("/cle");
      await page.waitForFunction(() => document.body.textContent?.includes("/clear"));
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.trim() === "/clear",
        {},
        composer,
      );
      await page.locator(send).click();
      await page.waitForSelector('[role="alertdialog"]', { visible: true });
      await page.locator('[role="alertdialog"] button[data-agent-confirm]').click();
      await page.waitForSelector('[role="alertdialog"]', { hidden: true });
      assert.equal(cleared, true);
      await page.waitForFunction(() => document.body.textContent?.includes("Предыдущий запрос"));
      await typePrompt("/");
      await page.waitForFunction(() =>
        document.body.textContent?.includes("Начать новый контекст Codex"),
      );
      assert.equal(
        await page.evaluate(() => document.body.textContent?.includes("Сжать контекст Codex")),
        false,
      );
      await typePrompt("/status");
      await page.locator(send).click();
      await page.waitForFunction(
        () =>
          document.body.textContent?.includes("Тестовая модель") &&
          Array.from(document.querySelectorAll('[role="status"]')).some((item) =>
            item.textContent?.includes("Codex · Готов к работе"),
          ),
      );
      await typePrompt("/help");
      await page.locator(send).click();
      await page.waitForFunction(() =>
        document.body.textContent?.includes("/clear — Начать новый контекст Codex"),
      );
      assert.equal(
        await page.evaluate(() => document.body.textContent?.includes("/compact —")),
        false,
      );
      for (const invalid of ["/", "/unsupported", "/compact/", "//compact"]) {
        await typePrompt(invalid);
        await page.locator(send).click();
        await page.waitForFunction(
          (text) => document.body.textContent?.includes(`Неизвестная команда ${text}. `),
          {},
          invalid,
        );
      }
      await typePrompt("/compact");
      await page.locator(send).click();
      await page.waitForFunction(() =>
        document.body.textContent?.includes("Сжатие контекста сейчас недоступно."),
      );
      assert.equal(compactId, undefined);
      await typePrompt("Новый запрос");
      const optionsRefreshed = page.waitForResponse(
        (response) =>
          resumedChat !== undefined &&
          new URL(response.url()).pathname.endsWith("/chat/codex/options"),
      );
      await page.locator(send).click();
      await page.waitForFunction(
        (selector) =>
          document.body.textContent?.includes("Новый запрос") &&
          document.querySelector(selector)?.textContent?.trim() === "",
        {},
        composer,
      );
      await optionsRefreshed;
      await typePrompt("/comp");
      await page.waitForFunction(() => document.body.textContent?.includes("Сжать контекст Codex"));
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("Новый запрос"),
        {},
        transcript,
      );
    },
    {
      chat: slashChat,
      async chatForPath(path, request) {
        if (path.endsWith("/options")) {
          return Response.json({
            clearContext: true,
            compactContext: !cleared || resumedChat !== undefined,
            models: [{ value: "fixture-model", displayName: "Тестовая модель" }],
            model: "fixture-model",
            accepts: [],
            reasoningEfforts: [],
            skills: [],
          });
        }
        if (request.method() === "POST" && path.endsWith("/clear")) {
          cleared = true;
          return Response.json(slashChat);
        }
        if (request.method() === "POST" && path.endsWith("/compact")) {
          compactId = JSON.parse((await request.fetchPostData()) ?? "{}").messageId;
          return Response.json(
            { ...slashChat, running: true, canInterrupt: true },
            { status: 202 },
          );
        }
        if (request.method() === "POST" && path.endsWith("/interrupt")) {
          compactInterrupted = true;
          return Response.json({});
        }
        if (request.method() === "POST" && path.endsWith("/send")) {
          const prompt = JSON.parse((await request.fetchPostData()) ?? "{}");
          assert.equal(prompt.text, "Новый запрос");
          resumedChat = [previous, { id: prompt.messageId, role: "author", text: prompt.text }];
          return Response.json({ ...slashChat, messages: resumedChat }, { status: 202 });
        }
        if (resumedChat && request.method() === "GET" && path.endsWith("/chat/codex"))
          return Response.json({ ...slashChat, messages: resumedChat });
        if (compactId && request.method() === "GET" && path.endsWith("/chat/codex")) {
          if (!compactFinished)
            return {
              ...slashChat,
              running: true,
              canInterrupt: !compactInterrupted,
            };
          return {
            ...slashChat,
            issue: "Сжатие контекста остановлено.",
          };
        }
      },
    },
  );

  const compactAttempts: string[] = [];
  let reportCompaction = false;
  await check(
    "Retrying Codex compaction after a lost response and reload keeps the command identity",
    async (page) => {
      const composer = '[aria-label="Сообщение агенту"][contenteditable]';
      const send = 'button[aria-label="Отправить"]';
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector('button[aria-label="Model"]', { visible: true });
      await page.locator(composer).fill("/compact");
      await page.locator(send).click();
      await page.waitForFunction(() =>
        document.body.textContent?.includes("Нет подтверждения отправки."),
      );
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector('button[aria-label="Model"]', { visible: true });
      assert.equal(await page.$eval(composer, (element) => element.textContent), "/compact");
      await page.$eval(
        transcript,
        (element, bytes) => {
          const transfer = new DataTransfer();
          transfer.items.add(new File([new Uint8Array(bytes)], "кадр.png", { type: "image/png" }));
          element.dispatchEvent(
            new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
          );
        },
        Array.from(fixturePng),
      );
      const image = 'button[aria-label="Открыть изображение кадр.png"]';
      await page.waitForSelector(image, { visible: true });
      await page.locator(send).click();
      await page.waitForFunction(() => document.body.textContent?.includes("Контекст Codex сжат."));
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent === "",
        {},
        composer,
      );
      assert.match(compactAttempts[0] ?? "", /^[0-9a-f-]{36}$/);
      assert.deepEqual(compactAttempts, [compactAttempts[0], compactAttempts[0]]);
      assert.ok(await page.$(image));
    },
    {
      chat: slashChat,
      async chatForPath(path, request) {
        if (path.endsWith("/options"))
          return Response.json({
            clearContext: true,
            compactContext: true,
            models: [{ value: "fixture-model", displayName: "Тестовая модель" }],
            model: "fixture-model",
            accepts: ["image/png"],
            reasoningEfforts: [],
            skills: [],
          });
        if (request.method() === "POST" && path.endsWith("/compact")) {
          compactAttempts.push(JSON.parse((await request.fetchPostData()) ?? "{}").messageId);
          if (compactAttempts.length === 2) reportCompaction = true;
          return Response.json({ message: "Подтверждение потеряно." }, { status: 502 });
        }
        if (reportCompaction && path.endsWith("/chat/codex"))
          return {
            ...slashChat,
            messages: [
              previous,
              { id: compactAttempts[0]!, role: "agent", text: "Контекст Codex сжат." },
            ],
          };
      },
    },
  );

  const claudeReply = Promise.withResolvers<void>();
  await check(
    "Claude's compact command shows normal sending progress",
    async (page) => {
      try {
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(loader, { hidden: true });
        await page.locator('[aria-label="Агент"]').click();
        await page
          .locator(() =>
            Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
              (option) => option.textContent?.trim() === "Claude Code",
            ),
          )
          .filter((option): option is HTMLElement => option instanceof HTMLElement)
          .click();
        await page.locator('[aria-label="Сообщение агенту"][contenteditable]').click();
        await page.keyboard.type("/compact");
        const request = page.waitForRequest(
          (request) =>
            request.method() === "POST" &&
            new URL(request.url()).pathname.endsWith("/chat/claude/send"),
        );
        await page.locator('button[aria-label="Отправить"]').click();
        assert.equal(JSON.parse((await request).postData() ?? "{}").text, "/compact");
        await page.waitForFunction(() =>
          document.body.textContent?.includes("Отправляем сообщение…"),
        );
        assert.equal(
          await page.evaluate(() => document.body.textContent?.includes("Сжимаем контекст Codex…")),
          false,
        );
      } finally {
        claudeReply.resolve();
      }
    },
    {
      async chatForPath(path, request) {
        if (path.endsWith("/chat/claude")) return Response.json(idleChat);
        if (path.endsWith("/chat/claude/options")) {
          return Response.json({ models: [], accepts: [], reasoningEfforts: [], skills: [] });
        }
        if (request.method() === "POST" && path.endsWith("/chat/claude/send")) {
          await claudeReply.promise;
          return Response.json(idleChat);
        }
      },
    },
  );
}
