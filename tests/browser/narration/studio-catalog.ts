import assert from "node:assert/strict";

import type { ElementHandle, HTTPRequest } from "puppeteer-core";
import { api } from "../../../apps/server/src/api";
import { silentMp3 } from "../fixtures/silent-mp3";
import { loader } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";

export async function narrationResponse(request: HTTPRequest, path: string) {
  if (path === "/narration/settings/storage")
    return Response.json({ samplesBytes: 0, intermediateBytes: 0 });
  if (request.method() === "GET" && path.endsWith("/narration/fragments"))
    return Response.json({ fragments: [] });
  if (request.method() === "GET" && path.endsWith("/narration/jobs"))
    return Response.json({ jobs: [] });
  if (request.method() === "GET" && path.endsWith("/narration/pending"))
    return Response.json({ pending: null, canTranscribe: false });
  if (
    /^\/projects\/[a-f0-9]{64}\/narration\/settings$/.test(path) &&
    /^(GET|PUT)$/.test(request.method())
  ) {
    const body = request.method() === "PUT" ? await request.fetchPostData() : undefined;
    if (body) assert.doesNotMatch(body, /apiKey|token|hasKey/i);
    return api.request(path, {
      method: request.method(),
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030",
      },
      body,
    });
  }
  const refreshCatalog = request.method() === "POST" && path === "/narration/settings/catalog";
  if ((request.method() === "GET" && path === "/narration/settings") || refreshCatalog) {
    if (refreshCatalog)
      assert.deepEqual(JSON.parse((await request.fetchPostData()) ?? "{}"), {
        provider: "routerai",
      });
    const model = (id: string, voices: string[]) => ({
      id,
      label: id,
      source: "built-in",
      voices: voices.map((voice) => ({ id: voice, label: voice })),
      capabilities: { instructions: false, dialogue: false, transcription: true },
    });
    return Response.json({
      provider: "routerai",
      providers: {
        gemini: {
          label: "Google Gemini",
          keySource: "none",
          hasKey: false,
          model: "gemini-3.8-flash-tts",
          voice: "Kore",
          defaultModel: "gemini-3.8-flash-tts",
          catalogStatus: "built-in",
          models: [
            {
              ...model("gemini-3.8-flash-tts", ["Kore"]),
              capabilities: { instructions: true, audioTags: true },
            },
          ],
        },
        routerai: {
          label: "RouterAI",
          keySource: "local",
          hasKey: true,
          model: "legacy/model",
          voice: "old-voice",
          defaultModel: "x-ai/grok-voice-tts-1.0",
          replacementModel: "x-ai/grok-voice-tts-1.0",
          catalogStatus: refreshCatalog ? "available" : "built-in",
          models: [
            model("x-ai/grok-voice-tts-1.0", ["eve", "ara", "rex", "sal", "leo"]),
            ...(refreshCatalog
              ? [
                  {
                    ...model("qwen/qwen-audio-3.1-tts-flash", [
                      "qwen-audio-3.1-tts-flash-veter_ru",
                    ]),
                    source: "api",
                  },
                ]
              : []),
          ],
        },
        polza: {
          label: "PolzaAI",
          model: "openai/gpt-4o-mini-tts",
          voice: "missing",
          hasKey: false,
          keySource: "none",
          defaultModel: "openai/gpt-4o-mini-tts",
          replacementVoice: "alloy",
          catalogStatus: "built-in",
          models: [model("openai/gpt-4o-mini-tts", ["alloy", "ash"])],
        },
      },
    });
  }
  if (request.method() === "POST" && path === "/narration/settings/sample") {
    const body = JSON.parse((await request.fetchPostData()) ?? "{}");
    assert.deepEqual(body, {
      provider: "routerai",
      model: "qwen/qwen-audio-3.1-tts-flash",
      voice: "qwen-audio-3.1-tts-flash-veter_ru",
      text: "Сегодня мы отправимся в путешествие и узнаем, как рождается звук.",
    });
    return Response.json({
      status: "ready",
      cached: true,
      audioMime: "audio/mpeg",
      model: body.model,
      voice: body.voice,
      audioBase64: Buffer.from(silentMp3(80)).toString("base64"),
    });
  }
}
export async function checkStudioCatalog({ check, origin }: Studio) {
  await check(
    "Narration suggests voices by model and plays a sample of the selected voice",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const voice = 'input[placeholder="Выберите или введите голос"]';
      const option = '[role="option"]';
      const model = 'input[placeholder="По умолчанию"]';
      const trigger = 'button[aria-label="Показать подсказки голосов"]';
      const valueOf = (selector: string) =>
        page.$eval(selector, (element) => (element as HTMLInputElement).value);

      await page.waitForSelector(model);
      assert.equal(await valueOf(model), "legacy/model");
      const manualVoice = 'input[placeholder="Идентификатор голоса"]';
      assert.equal(await valueOf(manualVoice), "old-voice");
      await page.waitForSelector("text/Встроенный каталог");
      await page.locator('button[aria-label="Показать подсказки моделей"]').click();
      await page.waitForSelector(option, { visible: true });
      assert.deepEqual(
        await page.$$eval(option, (items) => items.map((item) => item.textContent)),
        ["x-ai/grok-voice-tts-1.0"],
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(option, { hidden: true });
      await page.locator("text/Обновить каталог").click();
      await page.waitForSelector("::-p-text(Каталог обновлён)");
      assert.equal(await valueOf(model), "legacy/model");
      assert.equal(await valueOf(manualVoice), "old-voice");
      await page.locator("text/Выбрать x-ai/grok-voice-tts-1.0").click();
      assert.equal(await valueOf(model), "x-ai/grok-voice-tts-1.0");
      await page.locator(trigger).click();
      await page.waitForSelector(option, { visible: true });
      assert.deepEqual(
        await page.$$eval(option, (items) => items.map((item) => item.textContent)),
        ["eve", "ara", "rex", "sal", "leo"],
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(option, { hidden: true });
      await page.locator(model).fill("qwen/qwen-audio-3.1-tts-flash");
      await page.locator(voice).fill("veter");
      const russianVoice = "qwen-audio-3.1-tts-flash-veter_ru";
      const selected = await page.waitForFunction(
        (selector, value) =>
          [...document.querySelectorAll(selector)].find(
            (item) => item.textContent === value && item.getClientRects().length,
          ),
        {},
        option,
        russianVoice,
      );
      const suggestion = selected.asElement() as ElementHandle<HTMLElement> | null;
      assert.ok(suggestion);
      await suggestion.click();
      assert.equal(await valueOf(voice), russianVoice);

      const listen = 'button[aria-label="Послушать выбранный голос"]';
      const listenLabelFits = () =>
        page.$eval(listen, (button) => {
          const buttonBounds = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button);
          const contentBounds = range.getBoundingClientRect();
          return contentBounds.left > buttonBounds.left && contentBounds.right < buttonBounds.right;
        });
      assert.equal(await listenLabelFits(), true);
      await page.locator(listen).click();
      const sample = 'audio[aria-label="Пример выбранного голоса"]';
      const samplePlayer = await page.waitForSelector(sample, { visible: true });
      assert.ok(samplePlayer);
      await page.waitForFunction(
        (selector) => (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0.1,
        {},
        sample,
      );

      await page.locator(model).fill("qwen/qwen-audio-3.1-tts-next");
      await page.waitForSelector(sample, { hidden: true });
      assert.equal(await samplePlayer.evaluate((player) => player.paused), true);
      await page.waitForSelector(trigger, { hidden: true });
      await page.locator(manualVoice).fill("custom-voice");
      assert.equal(await valueOf(manualVoice), "custom-voice");
      await page.setViewport({ width: 445, height: 630 });
      assert.equal(await listenLabelFits(), true, "Listen label overflows in the narrow drawer");
      await page.locator('[aria-label="Провайдер озвучки"]').click();
      await page.locator("text/PolzaAI").click();
      await page.waitForSelector(voice);
      assert.equal(await valueOf(voice), "missing");
      await page.locator("text/Выбрать alloy").click();
      assert.equal(await valueOf(voice), "alloy");
    },
  );
}
