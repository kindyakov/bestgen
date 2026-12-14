import assert from "node:assert/strict";
import { sep } from "node:path";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { interactiveCard, publishCard } from "../../../apps/server/test/interactive-card-fixture";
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
        const send = `${surface} button[data-agent-confirm]`;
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
        // The API returns a canonical path, which Studio uses on reload.
        freshFolder: `${fixture.folder}${sep}.`,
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

export async function checkChatInteractiveFollowUp(studio: Studio) {
  const fixture = await chatFixture();
  const patchFirst = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const steerSeen = Promise.withResolvers<void>();
  const acknowledge = Promise.withResolvers<void>();
  const followUp = "Покажи ещё две концепции в этой карточке.";
  const source = interactiveCard
    .replace("RadioGroup(", 'RadioGroup(id="options", ')
    .replace(
      '  Button(label="Отправить"',
      `  Button(label="Ещё", final=false, action=Event("more", {choice: $/choice, comment: $/comment}, userMessage="${followUp}")),\n  Button(label="Отправить"`,
    );
  let finalTurns = 0;
  const accepted: string[] = [];
  try {
    fixture.onSteer(async (instruction) => {
      if (instruction.includes(followUp)) return "unavailable";
      accepted.push(instruction);
      steerSeen.resolve();
      await acknowledge.promise;
      return "delivered";
    });
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      for (const card of [source, source.replace('"concepts"', '"captions"')]) {
        const result = await publishCard(workspace, prompt, card);
        assert.equal(result.status, 0, result.output);
      }
      await patchFirst.promise;
      const patch = await publishCard(
        workspace,
        prompt,
        `<a2ui>
surface("concepts", update=true)
options = RadioGroup(label="Новые концепции", options=[
  {label: "Плакат", value: "poster"}, {label: "Карта", value: "map"}
], value=$/choice)
</a2ui>`,
      );
      assert.equal(patch.status, 0, patch.output);
      await finish.promise;
    });
    await studio.check(
      "Two Codex cards support updates, queue cancellation and a steer at turn completion",
      async (page) => {
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        const compose = '[aria-label="Сообщение агенту"][contenteditable]';
        await page.locator(compose).click();
        await page.keyboard.type("Покажи две карточки");
        await page.locator('button[aria-label="Отправить"]').click();
        const first = '[data-surface-id="concepts"]';
        const second = '[data-surface-id="captions"]';
        for (const [card, comment] of [
          [first, "Первый черновик"],
          [second, "Второй черновик"],
        ] as const) {
          await page.locator(`${card} [role="radio"]`).click();
          await page.locator(`${card} textarea`).fill(comment);
        }
        const more = `${first} button[data-agent-confirm^="${followUp}"]`;
        assert.match(
          await page.$eval(first, (card) => card.textContent ?? ""),
          /Покажи ещё две концепции/,
        );
        await page.locator(more).click();
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("В очереди"),
          {},
          first,
        );
        await page.locator(`${first} button[data-cancel-interactive]`).click();
        await page.waitForSelector(`${first} button[data-cancel-interactive]`, { hidden: true });
        patchFirst.resolve();
        await page.waitForFunction(
          (selector) =>
            document.querySelector(selector)?.textContent?.includes("Выберите актуальный вариант"),
          {},
          first,
        );
        assert.equal(
          await page.$eval(`${first} textarea`, (field) => field.value),
          "Первый черновик",
        );
        assert.equal(
          await page.$eval(`${second} textarea`, (field) => field.value),
          "Второй черновик",
        );
        assert.ok(await page.$(`${second} [role="radio"][aria-checked="true"]`));
        assert.equal(await page.$(`${first} [role="radio"][aria-checked="true"]`), null);
        const submit = 'button[data-agent-confirm^="Продолжи с выбранной концепцией."]';
        await page.locator(`${second} ${submit}`).click();
        await steerSeen.promise;
        const ended = fixture.nextTurnResult();
        finish.resolve();
        await ended;
        acknowledge.resolve();
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("Ответ отправлен"),
          {},
          second,
        );
        await fixture.waitForIdle();
        fixture.onNextTurn(async ({ prompt }) => {
          finalTurns++;
          assert.match(prompt, /Плакат \(poster\)\nКомментарий: Первый черновик/);
        });
        await page.locator(`${first} [role="radio"]`).click();
        await page.locator(`${first} ${submit}`).click();
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("Ответ отправлен"),
          {},
          first,
        );
        await fixture.waitForIdle();
        assert.equal(finalTurns, 1);
        assert.equal(accepted.length, 1);
        assert.match(accepted[0]!, /Комментарий: Второй черновик/);
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(`/projects/${fixture.projectId}/chat/codex`)) return;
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
    patchFirst.resolve();
    finish.resolve();
    acknowledge.resolve();
    await fixture.waitForIdle().catch(() => undefined);
    await fixture.close();
  }
}
