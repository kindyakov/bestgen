import assert from "node:assert/strict";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { publishCard } from "../../../apps/server/test/interactive-card-fixture";
import {
  storyboardCard,
  storyboardComposition,
} from "../../../apps/server/test/storyboard-fixture";
import type { Studio } from "../fixtures/studio";

export async function checkChatStoryboard(studio: Studio) {
  const fixture = await chatFixture(undefined, storyboardComposition);
  const surface = '[data-surface-id="storyboard"]';
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  const receipt = "Замечание получил для second-opening.";
  let deliveries = 0;
  let submissions = 0;
  try {
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      const published = await publishCard(workspace, prompt, storyboardCard);
      assert.equal(published.status, 0, published.output);
      fixture.onNextTurn(async ({ prompt: followup, emit }) => {
        deliveries++;
        assert.match(
          followup,
          /Сцена: 2\. Заставка \(second-opening\)\nЗамечание: Задержи заголовок\./,
        );
        assert.doesNotMatch(followup, /Убери подпись/);
        emit({
          type: "assistant_message",
          uuid: "storyboard-reply",
          message: { content: receipt },
        });
      });
    });
    await studio.check(
      "Same-named storyboard scenes keep independent drafts and send the selected scene ID",
      async (page) => {
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        await page.locator('[aria-label="Сообщение агенту"][contenteditable]').click();
        await page.keyboard.type("Покажи раскадровку");
        await page.locator('button[aria-label="Отправить"]').click();

        const tab = `${surface} [role="tab"]`;
        const field = `${surface} input[aria-label="Замечание к сцене"]`;
        await page.waitForSelector(tab, { visible: true });
        assert.deepEqual(
          await page.$$eval(tab, (tabs) => tabs.map((tab) => tab.textContent?.trim())),
          ["1. Заставка", "2. Заставка"],
        );
        await page.locator(field).fill("Убери подпись.");
        await page.focus(`${tab}[aria-selected="true"]`);
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.trim() === "2. Заставка",
          {},
          `${tab}[aria-selected="true"]`,
        );
        await page.locator(field).fill("Задержи заголовок.");
        await page.locator(`${surface} [role="tab"][aria-selected="false"]`).click();
        assert.equal(await page.$eval(field, (input) => input.value), "Убери подпись.");
        await page.locator(`${surface} [role="tab"][aria-selected="false"]`).click();
        assert.equal(await page.$eval(field, (input) => input.value), "Задержи заголовок.");
        assert.equal(submissions, 0);
        const confirm = `${surface} button[data-agent-confirm]`;
        await page.waitForFunction(
          (selector) =>
            document
              .querySelector(selector)
              ?.getAttribute("data-agent-confirm")
              ?.includes("2. Заставка (second-opening)\nЗамечание: Задержи заголовок."),
          {},
          confirm,
        );
        await page.locator('[aria-label="Развернуть чат"]').click();
        await page.waitForSelector('[aria-label="Свернуть чат"]', { visible: true });
        await page.locator(`${surface} button[aria-label="Открыть превью 2. Заставка"]`).click();
        await page
          .waitForFunction(
            (selector) => {
              const player = document.querySelector(selector + " hyperframes-player") as
                (HTMLElement & { currentTime?: number }) | null;
              return player && (player.currentTime ?? 0) >= 2 && (player.currentTime ?? 0) < 4;
            },
            {},
            surface,
          )
          .catch(async (cause: unknown) => {
            const detail = await page.$eval(surface, (card) => {
              const player = card.querySelector("hyperframes-player") as
                (HTMLElement & { ready?: boolean; currentTime?: number; duration?: number }) | null;
              return {
                text: card.textContent,
                source: player?.getAttribute("src"),
                time: player?.currentTime,
                ready: player?.ready,
                duration: player?.duration,
              };
            });
            throw new Error(JSON.stringify(detail), { cause });
          });
        await page.locator(`${surface} button[aria-label="Воспроизвести сцену"]`).click();
        await page.waitForFunction(
          (selector) => {
            const player = document.querySelector(selector + " hyperframes-player") as
              (HTMLElement & { currentTime: number }) | null;
            return player && player.currentTime > 2.05 && player.currentTime < 4;
          },
          {},
          surface,
        );
        assert.equal(submissions, 0);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        await page.waitForFunction(
          (selector) =>
            document.querySelector<HTMLInputElement>(selector)?.value === "Задержи заголовок.",
          {},
          field,
        );
        await page.locator(confirm).click();
        await page.waitForFunction(
          (text) => document.querySelector('[role="log"]')?.textContent?.includes(text),
          {},
          receipt,
        );
        assert.equal(submissions, 1);
        assert.equal(deliveries, 1);
        await page.waitForSelector(confirm, { hidden: true });
        assert.match(
          await page.$eval(surface, (card) => card.textContent ?? ""),
          /2\. Заставка \(second-opening\)/,
        );
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(chat)) return;
          const method = request.method();
          if (method === "POST" && path === `${chat}/interactive`) submissions++;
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
