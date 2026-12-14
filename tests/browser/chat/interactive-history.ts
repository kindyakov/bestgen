import { waitForStudioReady } from "../fixtures/selectors";
import assert from "node:assert/strict";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { interactiveCard, publishCard } from "../../../apps/server/test/interactive-card-fixture";
import type { Studio } from "../fixtures/studio";

const withFollowUp = interactiveCard.replace(
  '  Button(label="Отправить"',
  '  Button(label="Ещё", final=false, action=Event("more", {choice: $/choice, comment: $/comment}, userMessage="Покажи ещё варианты.")),\n  Button(label="Отправить"',
);

export async function checkChatInteractiveHistory(studio: Studio) {
  const fixture = await chatFixture();
  const original = `/projects/${fixture.projectId}`;
  const first = '[data-surface-id="concepts"]';
  const second = '[data-surface-id="captions"]';
  const close = (card: string) => `${card} button[aria-label="Закрыть карточку"]`;
  const expand = (card: string) => `${card} button[aria-label="Развернуть карточку"]`;
  const comment = (card: string) => `${card} textarea`;
  let replies = 0;
  try {
    await fixture.send("Старая текстовая переписка", async () => {});
    await fixture.waitForIdle();
    await fixture.send("Покажи две карточки", async ({ workspace, prompt }) => {
      for (const id of ["concepts", "captions"]) {
        const result = await publishCard(
          workspace,
          prompt,
          withFollowUp.replace('"concepts"', `"${id}"`),
        );
        assert.equal(result.status, 0, result.output);
      }
    });
    await fixture.waitForIdle();
    fixture.loseSession();
    const duplicate = await fixture.request(original + "/variants", {
      mode: "duplicate",
      name: "Второй вариант",
    });
    const other = `/projects/${duplicate.projectId}/chat/codex`;
    assert.deepEqual((await fixture.request(other)).messages, []);
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt);
      assert.equal(result.status, 0, result.output);
    });
    await fixture.request(other + "/send", { text: "Карточка для второго варианта" });

    await studio.check(
      "Interactive card drafts, folding and closing survive restart within their video variants",
      async (page) => {
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(`${first} textarea`, { visible: true });
        await page.locator(`${first} [role="radio"]`).click();
        await page.locator(comment(first)).fill("Основной черновик");
        await page.locator(comment(second)).fill("Второй черновик в основном");
        await page.locator(`${first} button[aria-label="Свернуть карточку"]`).click();
        await page.waitForSelector(comment(first), { hidden: true });
        await page.locator('header button[title="Второй вариант"]').click();
        await page.waitForSelector(second, { hidden: true });
        await page.locator(comment(first)).fill("Черновик копии");
        await page.locator('header button[title="Основной"]').click();
        await page.waitForSelector(expand(first), { visible: true });
        await page.goto("about:blank");
        await fixture.restart();
        await fixture.request("/projects/open", { folder: duplicate.folder });
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await waitForStudioReady(page);
        await page.waitForSelector(expand(first), { visible: true });
        assert.equal(await page.$(comment(first)), null);
        assert.match(
          await page.$eval('[role="log"]', (log) => log.textContent ?? ""),
          /Старая текстовая переписка/,
        );
        await page.locator(expand(first)).click();
        await page.waitForSelector(comment(first), { visible: true });
        assert.equal(
          await page.$eval(comment(first), (input) => (input as HTMLTextAreaElement).value),
          "Основной черновик",
        );
        assert.ok(await page.$(`${first} [role="radio"][aria-checked="true"]`));
        assert.equal(
          await page.$eval(comment(second), (input) => (input as HTMLTextAreaElement).value),
          "Второй черновик в основном",
        );
        fixture.onNextTurn(async ({ prompt }) => {
          replies++;
          assert.match(
            prompt,
            /Покажи ещё варианты\.\nВыбор: Атлас \(ink\)\nКомментарий: Основной черновик/,
          );
          assert.match(prompt, /Контекст восстановленной карточки A2UI/);
        });
        await page.locator(`${first} button[data-agent-confirm^="Покажи ещё"]`).click();
        await fixture.waitFor(async () =>
          (await fixture.chat()).messages.find(
            (entry) =>
              "role" in entry &&
              entry.interactive?.surfaceId === "concepts" &&
              entry.interactive.originSession,
          ),
        );
        await fixture.waitForIdle();
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector(comment(first), { visible: true });
        assert.equal(
          await page.$eval(comment(first), (input) => (input as HTMLTextAreaElement).value),
          "Основной черновик",
        );
        assert.ok(await page.$(`${first} [role="radio"][aria-checked="true"]`));
        assert.equal(
          await page.$eval(comment(second), (input) => (input as HTMLTextAreaElement).value),
          "Второй черновик в основном",
        );
        await page.locator(close(second)).click();
        await page.waitForFunction(
          (card) => document.querySelector(card)?.textContent?.includes("Закрыто"),
          {},
          second,
        );
        fixture.onNextTurn(async ({ prompt }) => {
          replies++;
          assert.match(prompt, /Выбор: Атлас \(ink\)\nКомментарий: Основной черновик/);
        });
        await page
          .locator(`${first} button[data-agent-confirm^="Продолжи с выбранной концепцией."]`)
          .click();
        await page.waitForFunction(
          (card) => document.querySelector(card)?.textContent?.includes("Ответ отправлен"),
          {},
          first,
        );
        await fixture.waitForIdle();
        await page.locator('header button[title="Второй вариант"]').click();
        await page.waitForFunction(
          (selector) =>
            document.querySelector<HTMLTextAreaElement>(selector)?.value === "Черновик копии",
          {},
          comment(first),
        );
        await page.locator('header button[title="Основной"]').click();
        await page.waitForFunction(
          (card) => document.querySelector(card)?.textContent?.includes("Основной черновик"),
          {},
          first,
        );
        assert.equal(await page.$(comment(first)), null);
        assert.equal(replies, 2);
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(original + "/chat/codex") && !path.startsWith(other)) return;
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
