import assert from "node:assert/strict";
import type { NarrationPage } from "./fixture";
export async function checkSynchronization({ page, open, act, approve }: NarrationPage) {
  await open('data-controls="true"');
  await page.waitForSelector("text/Озвучить текст");
  const posted = (operation: string) => ({
    url: "/api/bestgen/projects/variant/narration/" + operation,
    method: "POST",
  });
  assert.deepEqual(await act("Озвучить текст"), { ok: true, requests: [posted("jobs/plan")] });
  await page.waitForSelector("text/1200 знаков");
  await page.waitForSelector("text/Готово 1 из 3 · новых 2");
  assert.equal((await act("Запустить озвучку")).ok, false);
  await approve();
  assert.deepEqual(await act("Запустить озвучку"), {
    ok: true,
    requests: [posted("jobs/plan"), posted("jobs")],
  });
  await page.waitForSelector("text/Синхронизация не завершена.");
  await page.waitForSelector("text/Не удалось получить метки.");
  assert.ok(await page.$('audio[src$="assets/pending.wav"]'));
  assert.deepEqual(await act("Повторить синхронизацию"), {
    ok: true,
    requests: [posted("jobs/plan"), posted("jobs"), posted("retry-timing")],
  });
  await page.waitForSelector('body[data-updated="variant"]');
  await page.waitForSelector('audio[src$="assets/pending.wav"]', { hidden: true });
  await approve(false);
  assert.ok((await act("Проверить текст")).ok);
  await page.waitForSelector("text/Распознавание может быть платным");
  assert.equal((await act("Распознать и проверить")).ok, false);
  assert.equal((await act("Отмена")).requests.length, 3);
  await page.waitForSelector("text/Распознать и проверить", { hidden: true });
  await act("Проверить текст");
  await approve();
  assert.deepEqual((await act("Распознать и проверить")).requests.slice(3), [
    { mode: "words", allowRecognition: true },
  ]);
  await page.waitForSelector("text/Расхождений не найдено");
  assert.deepEqual((await act("Проверить текст")).requests.at(-1), { mode: "words" });
  await page.locator("text/Распознанный текст и границы слов").click();
  await page.waitForSelector("text/Привет!");
  await page.waitForSelector("text/0.14 – 1.75 с");
}
export async function checkJobRecovery({ page, open, act, approve }: NarrationPage) {
  await open('data-controls="true" data-job="uncertain"');
  await page.waitForSelector("text/Возможно повторное списание");
  assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
  assert.equal((await act("Повторить с риском списания")).ok, false);
  await approve();
  assert.deepEqual((await act("Повторить с риском списания")).requests, [{ allowUncertain: true }]);
  await page.waitForSelector('[role="progressbar"]');
  await page.waitForSelector("text/Готово 1 из 3");
  await act("Остановить озвучку");
  await page.waitForSelector("text/Озвучка остановлена");
  assert.deepEqual((await act("Продолжить")).requests.at(-1), { allowUncertain: false });
  await page.evaluate(() => {
    document.body.dataset.job = "stale";
  });
  await page.waitForSelector("text/Озвучить изменения");
  await act("Применить запись");
  await page.waitForSelector('body[data-updated="variant"]');
  await page.click("summary");
  await act("Удалить сборку");
  await page.waitForSelector("text/Подтвердить удаление сборки");
  await act("Оставить");
  assert.ok(await page.$("summary"));
  await act("Удалить сборку");
  await page.waitForSelector("text/Подтвердить удаление сборки");
  await act("Подтвердить удаление сборки");
  await page.waitForSelector("summary", { hidden: true });
}
export async function checkBackgroundJob({ page, open, act }: NarrationPage) {
  await open('data-controls="true" data-start="yes" data-approved="yes"');
  await page.waitForSelector("text/Озвучить текст");
  await act("Озвучить текст");
  await page.waitForSelector("text/Запустить озвучку");
  await act("Запустить озвучку");
  await page.waitForSelector('[role="progressbar"][data-indeterminate]');
  await page.evaluate(() => Reflect.get(window, "openOtherProject")());
  await page.waitForSelector("text/Второй проект");
  await page.evaluate(() => {
    document.body.dataset.job = "completed";
  });
  await page.waitForSelector("text/Озвучка готова");
  assert.equal(await page.$("body[data-updated]"), null);
}
export async function checkChatClip({ page, open, act, approve }: NarrationPage) {
  await open('data-controls="true" data-kind="clip" data-job="uncertain"');
  await page.waitForSelector("text/Возможно повторное списание");
  assert.ok(await page.$("text/Реплика из чата"));
  assert.equal((await act("Повторить с риском списания")).ok, false);
  await approve();
  assert.deepEqual((await act("Повторить с риском списания")).requests, [{ allowUncertain: true }]);
  await page.evaluate(() => {
    document.body.dataset.job = "completed";
  });
  await page.waitForSelector("summary");
  assert.match(await page.$eval("summary", (node) => node.textContent), /Реплика из чата/);
  await page.click("summary");
  await page.waitForSelector("text/Попросите агента");
  assert.equal(await page.$("text/Применить запись"), null);
  assert.equal(await page.$("body[data-updated]"), null);
}
