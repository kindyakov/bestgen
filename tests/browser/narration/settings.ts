import assert from "node:assert/strict";
import type { NarrationPage } from "./fixture";
import { silentMp3 } from "../fixtures/silent-mp3";
export async function checkNarrationKey({ page, open, act, approve }: NarrationPage) {
  await open("");
  await page.waitForSelector('input[type="password"]');
  assert.deepEqual(await act("Удалить ключ"), { ok: true, requests: [] });
  assert.deepEqual(await act("Подтвердить удаление"), { ok: false, requests: [] });
  await approve();
  assert.deepEqual(await act("Подтвердить удаление"), {
    ok: true,
    requests: [
      { provider: "polza", model: "custom/model", voice: "custom-voice", removeKey: true },
    ],
  });
  await page.waitForSelector("text/Ключ из окружения");
  assert.equal(await page.$("text/Удалить ключ"), null);
}
export async function checkVoiceSamples({ page, open, act, approve }: NarrationPage) {
  await open(
    `data-provider="gemini" data-sample="${Buffer.from(silentMp3(80)).toString("base64")}"`,
  );
  await page.waitForSelector('input[type="password"]');
  await page.locator("text/Сравнить голоса").click();
  assert.ok((await act("Поиск голоса", "лёгкий")).ok);
  await page.waitForSelector('[aria-label="Послушать Kore"]', { hidden: true });
  assert.ok((await act("Текст образца", "Мой пример")).ok);
  assert.ok((await act("Инструкция диктору", "Мягко")).ok);
  const sample = {
    provider: "gemini",
    model: "gemini-3.8-flash-tts",
    voice: "Aoede",
    instructions: "Мягко",
    text: "Мой пример",
  };
  assert.deepEqual(await act("Послушать Aoede"), { ok: true, requests: [sample] });
  await page.waitForSelector("text/расходует квоту");
  assert.deepEqual(await act("Создать образец"), { ok: false, requests: [sample] });
  await approve();
  const approved = { ...sample, allowSynthesis: true };
  assert.deepEqual(await act("Создать образец"), { ok: true, requests: [sample, approved] });
  await page.waitForFunction(() => (document.querySelector("audio")?.currentTime ?? 0) > 0);
  assert.ok((await act("Поиск голоса", "")).ok);
  await page.locator('[aria-label="Послушать Kore"]').click();
  await page.locator("text/Создать образец").click();
  await page.waitForSelector("text/Образец Kore");
  assert.deepEqual((await act("Послушать Aoede")).requests, [
    sample,
    approved,
    { ...sample, voice: "Kore" },
    { ...approved, voice: "Kore" },
    sample,
  ]);
  await page.waitForSelector("text/Из кеша");
  assert.equal(
    await page.$eval(
      'input[placeholder="Выберите или введите голос"]',
      (el) => (el as HTMLInputElement).value,
    ),
    "Kore",
  );
}
export async function checkVariantVoice({ page, open, act }: NarrationPage) {
  await open('data-controls="true" data-recording="yes"');
  await page.waitForSelector("text/Переозвучить текст");
  await page.waitForSelector("text/Запись · Puck · 2.50 с");
  await page.waitForSelector("text/Новый голос · Kore");
  await page.locator("text/Голос диктора").click();
  assert.deepEqual(await act("Настроить для варианта"), {
    ok: true,
    requests: [{ mode: "custom" }],
  });
  await page.waitForSelector("text/Инструкция диктору");
  assert.equal(await page.$('input[type="password"]'), null);
  assert.deepEqual(await act("Вернуть настройки студии"), {
    ok: true,
    requests: [{ mode: "custom" }, { mode: "inherit" }],
  });
  await page.waitForSelector("text/Настроить для варианта");
}
export async function checkGeminiConnection({ page, open, act }: NarrationPage) {
  await open('data-provider="gemini"');
  await page.waitForSelector('input[type="password"]');
  assert.ok(await page.$('a[href="https://aistudio.google.com/apikey"]'));
  const model = 'input[placeholder="По умолчанию"]';
  await page.click('button[aria-label="Показать подсказки моделей"]');
  await page.waitForSelector("text/Gemini 3.8 Flash-Lite TTS");
  await page.click("text/Gemini 3.8 Flash-Lite TTS");
  assert.equal(
    await page.$eval(model, (input) => (input as HTMLInputElement).value),
    "gemini-3.8-flash-lite-tts",
  );
  await page.click('button[aria-label="Показать подсказки голосов"]');
  await page.waitForSelector("text/Puck");
  await page.click("text/Puck");
  assert.ok((await act("Инструкция диктору", "Читайте спокойно.")).ok);
  const values = {
    provider: "gemini",
    model: "gemini-3.8-flash-lite-tts",
    voice: "Puck",
    instructions: "Читайте спокойно.",
  };
  assert.deepEqual(await act("Проверить подключение"), { ok: true, requests: [values] });
  await page.waitForSelector("text/Синтез речи не проверялся");
  assert.equal(await page.$("audio"), null);
  assert.deepEqual(await act("Сохранить настройки"), { ok: true, requests: [values, values] });
}
export async function checkStorage({ page, open, act, approve }: NarrationPage) {
  await open('data-provider="gemini"');
  await page.waitForSelector("text/Образцы голосов · 2 МиБ");
  assert.equal((await act("Очистить временные файлы")).ok, false);
  await approve();
  assert.equal((await act("Очистить временные файлы")).ok, true);
  await page.waitForSelector("text/Образцы голосов · 0 Б");
  await page.waitForSelector("text/Промежуточные записи · 5 МиБ");
}
