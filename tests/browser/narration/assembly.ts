import assert from "node:assert/strict";
import type { NarrationPage } from "./fixture";
export async function checkAssembly({ page, open, act, approve }: NarrationPage) {
  for (const variant of [false, true]) {
    await open(variant ? 'data-controls="true"' : "");
    await page.waitForSelector("text/Словарь произношения");
    await act("Словарь произношения");
    await page.waitForSelector("text/Добавить слово");
    await act("Добавить слово");
    await act("Написание 1", "Kubernetes");
    await act("Произношение 1", "Кубернетес");
    const url =
      "/api/bestgen" + (variant ? "/projects/variant" : "") + "/narration/settings/pronunciation";
    assert.deepEqual((await act("Сохранить словарь")).requests, [
      { url, body: { entries: [{ word: "Kubernetes", pronunciation: "Кубернетес" }] } },
    ]);
    await page.waitForSelector("text/Словарь сохранён");
    await act("Удалить слово 1");
    assert.deepEqual((await act("Сохранить словарь")).requests.at(-1), {
      url,
      body: { entries: [] },
    });
  }
  await open('data-controls="true" data-local="yes"');
  await page.waitForSelector("text/Озвучить текст");
  await act("Скорость речи, ×", "1.25");
  await act("Хронометраж, с", "60");
  const options = { force: false, speed: 1.25, duration: 60 };
  assert.deepEqual((await act("Озвучить текст")).requests, [options]);
  await page.waitForSelector("text/Запустить озвучку");
  await act("Скорость речи, ×", "1.6");
  await page.waitForSelector("text/Запустить озвучку", { hidden: true });
  await page.waitForSelector("text/Введите скорость");
  await act("Скорость речи, ×", "1.25");
  await act("Озвучить текст");
  await page.waitForSelector("text/Запустить озвучку");
  assert.deepEqual((await act("Запустить озвучку")).requests.at(-1), {
    ...options,
    fingerprint: "local",
  });
  for (const fit of [true, false]) {
    const issue = fit ? "fit" : "pause";
    await open('data-controls="true" data-job="failed" data-issue="' + issue + '"');
    await page.waitForSelector("text/" + (fit ? "1,583×" : "Распознавание может быть платным"));
    const action = fit ? "Ускорить эту сборку" : "Распознать для паузы";
    if (!fit) assert.ok(await page.$("text/отправим аудио в RouterAI"));
    if (fit) {
      await act("Изменить хронометраж");
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute("placeholder")),
        "По записи",
      );
      await act("Сократить с агентом");
      await page.waitForSelector("text/Сократи текст диктора до 60 с");
      await act("Редактировать текст");
      await page.waitForSelector("body[data-editing]");
    }
    assert.deepEqual(await act(action), { ok: false, requests: [] });
    assert.deepEqual(await act("Оставить запись"), { ok: true, requests: [] });
    assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
    assert.equal(await page.$("text/" + action), null);
    await act("Показать варианты");
    await approve();
    assert.deepEqual((await act(action)).requests, [
      fit ? { approvedSpeed: 95 / 60 } : { allowPauseRecognition: true },
    ]);
    assert.ok(await page.$('input[min="0.75"][max="1.5"]'));
  }
  await open('data-controls="true" data-job="failed" data-issue="timing"');
  await page.waitForSelector("text/Событие «title» · фраза «Цены растут»");
  await page.waitForSelector("text/Распознавание может быть платным");
  assert.ok(await page.$("text/отправим фрагменты в Google Gemini и PolzaAI"));
  assert.equal(await page.$("text/Повторить синхронизацию"), null);
  const sync = "Распознать и синхронизировать";
  assert.deepEqual(await act(sync), { ok: false, requests: [] });
  assert.deepEqual(await act("Оставить запись"), { ok: true, requests: [] });
  assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
  await act("Показать варианты");
  await approve();
  assert.deepEqual((await act(sync)).requests, [{ allowTimingRecognition: true }]);
  await open('data-controls="true" data-job="failed" data-issue="timing" data-marks="cached"');
  await page.waitForSelector("text/Используем готовые метки.");
  assert.ok(await page.$("text/Синхронизировать по меткам"));
  assert.equal(await page.$("text/Распознавание может быть платным"), null);
  assert.equal(await page.$("text/Провайдер записи неизвестен"), null);
  await approve();
  assert.deepEqual((await act("Синхронизировать по меткам")).requests, [
    { allowTimingRecognition: false },
  ]);
  await open('data-controls="true" data-job="failed" data-issue="pause" data-marks="unknown"');
  await page.waitForSelector("text/Провайдер записи неизвестен");
  assert.equal(await page.$("text/Используем готовые метки."), null);
  await open('data-controls="true" data-job="failed" data-issue="conflict"');
  await page.waitForSelector("text/Событие «title» · фраза «Цены растут»");
  await page.waitForSelector("text/Проверьте привязку фразы");
  assert.equal(await page.$("text/" + sync), null);
  assert.deepEqual(await act("Выбрать другой дубль"), { ok: true, requests: [] });
  await page.waitForSelector('article[aria-label="Фрагмент 1"]');
  await open('data-editor="true"');
  const text = 'textarea[aria-label="Текст диктора"]';
  await page.waitForSelector(text);
  await page.focus(text);
  await page.keyboard.press("Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await act("Пауза, с", "1.5");
  await act("Вставить паузу");
  assert.equal(
    await page.$eval(text, (el) => (el as HTMLTextAreaElement).value),
    "Привет[pause:1.5] мир",
  );
}
