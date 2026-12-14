import assert from "node:assert/strict";
import type { Studio } from "../fixtures/studio";
import { idleChat } from "../fixtures/requests";
import { loader, transcript } from "../fixtures/selectors";

export async function checkChatReconnect({ check, origin }: Studio) {
  let submitted = 0;
  const accepted: typeof idleChat = { ...idleChat, messages: [] };
  await check(
    "Chat reconciles an accepted message after a lost POST acknowledgement",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const composer = '[data-slot="composer"] [contenteditable="true"]';
      await page.locator(composer).fill("Запусти монтаж");
      await page.locator('button[aria-label="Отправить"]').click();
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("Монтаж принят"),
        {},
        transcript,
      );
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent === "",
        {},
        composer,
      );
      assert.equal(submitted, 1);
    },
    {
      async chatForPath(path, request) {
        if (path.endsWith("/send")) {
          submitted++;
          const { messageId, text } = JSON.parse((await request.fetchPostData())!);
          accepted.messages = [
            { id: messageId ?? "unknown", role: "author", text, turn: "only" },
            { id: "receipt", role: "agent", text: "Монтаж принят", turn: "only" },
          ];
          return new Response(null, { status: 502 });
        }
        if (path.endsWith("/chat/codex")) return accepted;
      },
    },
  );
  let phase: "running" | "offline" | "done" = "running";
  let sends = 0;
  await check(
    "Chat reconnects to the original request without resending or discarding a draft",
    async (page) => {
      const composer = '[data-slot="composer"] [contenteditable="true"]';
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(composer).fill("Следующий вопрос");
      assert.equal(await page.$eval(composer, (el) => el.textContent), "Следующий вопрос");
      phase = "offline";
      const retry = 'button[aria-label="Восстановить соединение"]';
      await page.waitForSelector(retry, { visible: true });
      phase = "done";
      await page.locator(retry).click();
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("Монтаж готов"),
        {},
        transcript,
      );
      await page.waitForSelector(retry, { hidden: true });
      assert.equal(
        (await page.$eval(transcript, (el) => el.textContent))?.match(/Собери ролик/g)?.length,
        1,
      );
      assert.equal(await page.$eval(composer, (el) => el.textContent), "Следующий вопрос");
      assert.equal(sends, 0);
    },
    {
      chatForPath(path) {
        if (path.endsWith("/send")) sends++;
        if (!path.endsWith("/chat/codex")) return;
        if (phase === "offline") return new Response(null, { status: 503 });
        const chat = {
          ...idleChat,
          running: phase === "running",
          messages: [
            { id: "author", turn: "original", role: "author" as const, text: "Собери ролик" },
          ],
        };
        return phase === "done"
          ? {
              ...chat,
              messages: [
                ...chat.messages,
                { id: "answer", turn: "original", role: "agent", text: "Монтаж готов" },
              ],
            }
          : chat;
      },
    },
  );
}
