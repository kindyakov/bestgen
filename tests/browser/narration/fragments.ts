import assert from "node:assert/strict";
import type { NarrationPage } from "./fixture";
import { silentMp3 } from "../fixtures/silent-mp3";
export async function checkFragments({ page, open, act, approve }: NarrationPage) {
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    if (request.url().endsWith("/assets/active.wav"))
      void request.respond({ contentType: "audio/mpeg", body: Buffer.from(silentMp3(300)) });
    else if (request.url().endsWith("/fragments/1/takes/b/audio"))
      void request.respond({ contentType: "audio/mpeg", body: Buffer.from(silentMp3(115)) });
    else void request.abort();
  });
  await open('data-controls="true" data-fragments="yes"');
  await page.waitForSelector("text/Используем готовое распознавание");
  assert.deepEqual(await act("Проверить текст"), { ok: true, requests: [{ mode: "words" }] });
  await page.waitForSelector("text/Возможные расхождения");
  await page.waitForSelector("text/Пропуск · Начало");
  await page.waitForSelector("text/Число · 10 → 20");
  await page.waitForSelector("text/Повтор · Конец");
  await act("Слушать с 2.10 с");
  const source = 'audio[src$="/assets/active.wav"]';
  await page.waitForFunction(() => {
    const audio = document.querySelector<HTMLAudioElement>('audio[src$="/assets/active.wav"]');
    return audio && !audio.paused && audio.currentTime >= 2.1 && audio.currentTime < 3;
  });
  await page.$eval(source, (el) => (el as HTMLAudioElement).pause());
  assert.deepEqual((await act("Переозвучить в 2.10 с")).requests, [{ mode: "words" }]);
  await page.waitForSelector('article[aria-label="Фрагмент 2"] ::-p-text(Записать дубль)');
  assert.equal((await act("Записать дубль")).ok, false);
  await act("Отмена");
  await page.locator("text/Текст").click();
  await page
    .locator('textarea[aria-label="Текст диктора"]')
    .fill("Начало.\n\nГде мы?\nУ м.\n\nКонец.");
  await page.locator("text/Сохранить").click();
  await page.waitForSelector("text/Сохранено в папке проекта");
  assert.equal(await page.$("text/Возможные расхождения"), null);
  await page.locator("text/Фрагменты").click();
  await page.waitForFunction(() =>
    document.querySelector('article[aria-label="Фрагмент 2"] > p')?.textContent?.includes("У м."),
  );
  const headers = 'article[aria-label^="Фрагмент "] > header';
  assert.deepEqual(
    await page.$$eval(headers, (nodes) =>
      nodes.map((node) => node.textContent?.includes("Изменён")),
    ),
    [false, true, false],
  );
  const active = () => page.$$eval(headers, (nodes) => nodes.map((node) => node.innerText));
  const [first, , last] = await active();
  await page.locator("text/Подготовка озвучки").click();
  assert.ok((await act("Озвучить изменения")).ok);
  await page.waitForSelector("text/Готово 2 из 3 · новых 1");
  assert.equal((await act("Запустить озвучку")).ok, false);
  await approve();
  await act("Запустить озвучку");
  await page.waitForSelector("text/Дорожка · 7.0 с");
  const updated = await active();
  assert.equal(updated[0], first);
  assert.match(updated[1]!, /Дубль 2/);
  assert.match(last!, /4.00 – 6.00 с/);
  assert.match(updated[2]!, /5.00 – 7.00 с/);
  assert.match(updated[2]!, /Дубль 1/);
  await page.locator("text/Дубли (2)").click();
  await page.waitForSelector("text/Середина.");
  const playback = 'audio[src$="/takes/b/audio"]';
  const card = `section:has(> ${playback})`;
  assert.match(await page.$eval(card, (el) => el.textContent!), /Где мы\?\nУ м\./);
  const lines = await page.$$eval(card + " li", (items) => items.map((item) => item.textContent));
  assert.match(lines[0]!, /Иван.*Puck.*Тихо.*Где мы\?/s);
  assert.match(lines[1]!, /Анна.*Kore.*Бодро.*У метро\./s);
  assert.equal((await act("Повторить дубль 1 фрагмента 2 с исходными настройками")).ok, false);
  await page.$eval(playback, (audio) => (audio as HTMLAudioElement).play());
  await page.waitForFunction(
    (selector) => (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0,
    {},
    playback,
  );
  await page.$eval(playback, (audio) => (audio as HTMLAudioElement).pause());
  assert.ok((await act("Новый дубль фрагмента 2")).ok);
  assert.deepEqual((await act("Записать дубль")).requests.at(-1), { mode: "new" });
  await page.waitForSelector("text/Дубль 3");
  await page.waitForSelector("text/gemini · gemini-3.8-flash-tts · Kore · Бодро");
  assert.deepEqual((await act("Собрать дорожку")).requests.at(-1), { assembly: { speed: 1 } });
  await page.waitForSelector("text/Дорожка · 8.0 с");
  assert.match((await active())[2]!, /6.00 – 8.00 с/);
  assert.deepEqual((await act("Выбрать дубль 2 фрагмента 2")).requests.at(-1), { take: "b" });
  await page.waitForSelector("text/Выбран дубль 2");

  assert.ok((await act("Повторить дубль 2 фрагмента 2 с исходными настройками")).ok);
  assert.deepEqual((await act("Записать дубль")).requests.at(-1), {
    mode: "new",
    originalTake: "b",
  });
  await page.waitForSelector("text/Выбран дубль 3");
  await act("Выбрать дубль 2 фрагмента 2");
  await page.waitForSelector("text/Выбран дубль 2");
  await act("Собрать дорожку");
  await page.waitForSelector("text/Сборка не удалась");
  assert.ok(await page.$('audio[src$="/jobs/long/audio"]'));
}
