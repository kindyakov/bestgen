import assert from "node:assert/strict";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import {
  animationComposition,
  publishCard,
} from "../../../apps/server/test/interactive-card-fixture";
import { saveVoiceSamples, voiceCard } from "../../../apps/server/test/interactive-voice-fixture";
import type { Studio } from "../fixtures/studio";

export async function checkChatVoice(studio: Studio) {
  const fixture = await chatFixture(undefined, animationComposition);
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  const surface = '[data-surface-id="voice_samples"]';
  const turns: string[] = [];
  try {
    await saveVoiceSamples(fixture.state);
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      const card = await publishCard(workspace, prompt, voiceCard);
      assert.equal(card.status, 0, card.output);
      fixture.onNextTurn(async ({ prompt }) => {
        turns.push(prompt);
      });
    });
    await studio.check(
      "Codex chat plays saved samples without changing the selected voice",
      async (page) => {
        const narrationWrites: string[] = [];
        page.on("request", (request) => {
          if (request.method() !== "GET" && request.url().includes("/narration/"))
            narrationWrites.push(request.url());
        });
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        await page
          .locator('[aria-label="Сообщение агенту"][contenteditable]')
          .fill("Покажи голоса");
        await page.locator('button[aria-label="Отправить"]').click();
        await page.waitForSelector(`${surface} [aria-label="Послушать Тёплый голос"]`, {
          timeout: 8000,
        });
        const radios = `${surface} [role="radio"]`;
        await page.focus(radios);
        await page.keyboard.press("Space");
        const selected = () =>
          page.$eval(`${radios}[aria-checked="true"]`, (radio) =>
            radio.closest("label")?.textContent?.trim(),
          );
        assert.match((await selected()) ?? "", /Тёплый голос/);
        for (const voice of ["Тёплый голос", "Спокойный голос"]) {
          await page.locator(`${surface} [aria-label="Послушать ${voice}"]`).click();
          await page.waitForFunction(
            (selector, title) =>
              Array.from(document.querySelectorAll<HTMLAudioElement>(`${selector} audio`)).some(
                (audio) =>
                  audio.getAttribute("aria-label") === title &&
                  !audio.paused &&
                  audio.currentTime > 0.1,
              ),
            {},
            surface,
            voice,
          );
        }
        assert.match((await selected()) ?? "", /Тёплый голос/);
        assert.equal(await page.$(`${surface} [aria-label="Послушать Недоступный голос"]`), null);
        assert.match(
          await page.$eval(surface, (card) => card.textContent ?? ""),
          /Образец недоступен/,
        );
        await page.focus(`${radios}[aria-checked="true"]`);
        await page.keyboard.press("ArrowDown");
        const submit = `${surface} [aria-label="Отправить голос"]`;
        assert.match(
          await page.$eval(submit, (button) => button.getAttribute("data-agent-confirm") ?? ""),
          /Голос: Спокойный голос \(routerai · fixture-tts · Puck\)/,
        );
        assert.deepEqual(turns, []);
        await page.focus(submit);
        await page.keyboard.press("Enter");
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("Ответ отправлен"),
          {},
          surface,
        );
        await fixture.waitForIdle();
        assert.equal(turns.length, 1);
        assert.match(turns[0]!, /Голос: Спокойный голос \(routerai · fixture-tts · Puck\)/);
        assert.deepEqual(narrationWrites, []);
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
