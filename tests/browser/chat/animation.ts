import { waitForStudioReady } from "../fixtures/selectors";
import assert from "node:assert/strict";
import { join } from "node:path";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import {
  animationComposition,
  publishAnimationCard,
} from "../../../apps/server/test/interactive-card-fixture";
import type { Studio } from "../fixtures/studio";

export async function checkChatAnimation(studio: Studio) {
  const fixture = await chatFixture(undefined, animationComposition);
  const surface = '[aria-label="Интерактивное сообщение"]';
  const preview = `${surface} [aria-label="Предпросмотр движения"]`;
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  const composition = Bun.file(join(fixture.folder, "index.html"));
  const original = await composition.text();
  const receipt = "Получил настройки сцены intro.";
  let replies = 0;
  let requests = 0;
  try {
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      assert.match(prompt, /Настрой анимацию/);
      const publication = await publishAnimationCard(workspace, prompt);
      assert.equal(publication.status, 0, publication.output);
      fixture.onNextTurn(async ({ prompt: followup, emit }) => {
        replies++;
        assert.match(
          followup,
          /Сцена: intro\nДлительность: 0\.8 с\nНаправление: Влево \(left\)\nПлавность: включена/,
        );
        emit({ type: "assistant_message", uuid: "animation-reply", message: { content: receipt } });
      });
    });
    await studio.check(
      "Animation settings survive reload and change the visible movement before a single chat reply",
      async (page) => {
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        const play = `${surface} button[aria-label="Запустить предпросмотр"]`;
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await waitForStudioReady(page);
        await page.locator('[aria-label="Сообщение агенту"][contenteditable]').click();
        await page.keyboard.type("Настрой анимацию");
        await page.locator('button[aria-label="Отправить"]').click();
        await page.locator(play).click();
        await page.waitForFunction(
          (selector) =>
            Boolean(document.querySelector(selector)?.getAnimations({ subtree: true }).length),
          {},
          preview,
        );

        const slider = `${surface} input[type="range"]`;
        const number = `${surface} input[aria-label="Длительность, с"]`;
        await page.waitForSelector(`${slider}:enabled`);
        await page.focus(slider);
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(
          (selector) =>
            Number(document.querySelector<HTMLInputElement>(selector)?.value.replace(",", ".")) ===
            0.7,
          {},
          number,
        );
        await page.focus(number);
        await page.keyboard.press("ArrowUp");
        await page.waitForFunction(
          (selector) => Number(document.querySelector<HTMLInputElement>(selector)?.value) === 0.8,
          {},
          slider,
        );
        await page.click(`${surface} [aria-label="Направление"]`);
        await page.waitForSelector('[role="listbox"] [role="option"]', { visible: true });
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await page.click(`${surface} [role="switch"]`);
        await fixture.waitForIdle();
        await page.goto("about:blank");
        await fixture.restart();
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await waitForStudioReady(page);
        await page.locator(play).click();

        await page.waitForFunction(
          (selector) => {
            const [animation] =
              document.querySelector(selector)?.getAnimations({ subtree: true }) ?? [];
            const effect = animation?.effect as KeyframeEffect | undefined;
            const frames = effect?.getKeyframes();
            if (
              effect?.getTiming().duration !== 800 ||
              frames?.[0]?.easing !== "ease-in-out" ||
              frames[0].transform !== "translateX(42px)"
            )
              return false;
            const object = effect.target;
            if (!object) return false;
            const x = new DOMMatrixReadOnly(getComputedStyle(object).transform).m41;
            return x > 0 && x < 42;
          },
          {},
          preview,
        );
        assert.equal(requests, 0);
        assert.equal(replies, 0);
        assert.equal(await composition.text(), original);
        const text = await page.$eval(surface, (card) => card.textContent ?? "");
        assert.match(text, /Сцена: intro/);
        assert.match(text, /Длительность: 0\.8 с/);
        assert.match(text, /Направление: Влево/);
        assert.match(text, /Плавность: включена/);
        await page.click(`${surface} button[data-agent-confirm]`);
        await page.waitForFunction(
          (message) => document.querySelector('[role="log"]')?.textContent?.includes(message),
          {},
          receipt,
        );
        assert.equal(requests, 1);
        assert.equal(replies, 1);
        assert.equal(await composition.text(), original);
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(chat)) return;
          const method = request.method();
          if (method === "POST" && path === `${chat}/interactive`) requests++;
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
