import assert from "node:assert/strict";
import type { ElementHandle } from "puppeteer-core";
import { confirmTemplate } from "./templates";
import { holdRequest } from "../fixtures/requests";
import type { Studio } from "../fixtures/studio";
import { loader, preview, play, sidebar, sidePanel } from "../fixtures/selectors";

export async function checkVariants({ check, origin }: Studio) {
  const variantTrigger =
    'button[aria-pressed="true"] + button[aria-label^="Действия с вариантом "]';
  const sampleVariant = "Короткая версия";
  const sampleCopy = "Короткая версия — копия";
  const renamedCopy = "Версия для публикации";
  const variantGates = { open: Promise.resolve(), preview: Promise.resolve() };
  await check(
    "Project header creates, duplicates, renames, restores, and deletes video variants",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      const header = await page.$eval("header", (element) => element.innerText);
      assert.match(header, /Проект/);
      assert.match(header, /Расположение/);

      const active = (name: string) =>
        page.waitForSelector(`header button[aria-pressed="true"][title="${name}"]`, {
          visible: true,
        });
      async function clickMenuItem(name: string) {
        const handle = await page.waitForFunction(
          (name) =>
            [
              ...document.querySelectorAll<HTMLElement>(
                '[role="menuitem"], [role="menuitemradio"]',
              ),
            ].find(
              (item) => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === name,
            ),
          {},
          name,
        );
        const item = handle.asElement() as ElementHandle<HTMLElement> | null;
        assert.ok(item);
        await item.click();
      }
      const variantName = '[role="dialog"] input';
      const submit = '[role="dialog"] button[type="submit"]';
      await page.locator('button[aria-label="Создать вариант"]').click();
      await page.locator(variantName).fill(sampleVariant);
      await page.locator('[role="dialog"] button[aria-label="Выбрать шаблон"]').click();
      await page.locator('button[aria-label="Цифры"]').click();
      await confirmTemplate(page);
      await page.locator('button[aria-label="Выбрать шаблон, текущий Цифры"]').wait();
      assert.equal(
        await page.$eval(variantName, (input) => (input as HTMLInputElement).value),
        sampleVariant,
      );
      await page.locator(submit).click();
      await active(sampleVariant);
      async function openVoice() {
        await page.locator(`${sidebar} button[aria-label="Файлы проекта"]`).click();
        await page.locator("text/narration.md").click();
        await page.locator("text/Голос диктора").click();
      }
      async function closeVoice() {
        await page.locator('[data-open] > header button[aria-label="Закрыть документ"]').click();
        await page.waitForSelector('[role="dialog"]', { hidden: true });
        if (await page.$(sidePanel)) await page.keyboard.press("Escape");
      }
      async function chooseVoice(value: string) {
        await page.locator('input[placeholder="Выберите или введите голос"]').fill(value);
        await page.keyboard.press("Escape");
        await page.locator("text/Сохранить для варианта").click();
        await page.waitForSelector(`text/Вариант · ${value} ·`);
        await closeVoice();
      }
      await openVoice();
      await page.locator("text/Настроить для варианта").click();
      await page.locator('[aria-label="Провайдер озвучки"]').click();
      await page.locator("text/PolzaAI").click();
      await chooseVoice("alloy");
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      await page.locator(variantTrigger).click();
      await clickMenuItem("Дублировать");
      const name = await page.locator(variantName).waitHandle();
      assert.equal(await name.evaluate((input) => (input as HTMLInputElement).value), sampleCopy);
      await page.locator(submit).click();
      await active(sampleCopy);
      await page.waitForSelector('[role="dialog"]', { hidden: true });

      await openVoice();
      await page.waitForSelector("text/Вариант · alloy ·");
      await chooseVoice("ash");
      await page.locator(`header button[title="${sampleVariant}"]`).click();
      await active(sampleVariant);
      await openVoice();
      await page.waitForSelector("text/Вариант · alloy ·");
      await closeVoice();
      await page.locator(`header button[title="${sampleCopy}"]`).click();
      await active(sampleCopy);
      const switching = holdRequest();
      variantGates.open = switching.wait;
      try {
        await page.locator('header button[title="Основной"]').click();
        await page.waitForSelector('header button[title="Основной"][aria-busy="true"]:disabled');
        await active(sampleCopy);
        assert.match(await page.$eval("header", (element) => element.innerText), /Открываем…/);
      } finally {
        switching.release();
      }
      await active("Основной");
      assert.equal(await page.$('header button[aria-busy="true"]'), null);
      await page.locator(`button[aria-label="Действия с вариантом ${sampleCopy}"]`).click();
      const copyOption = await page.waitForSelector('[role="menu"]');
      assert.match((await copyOption?.evaluate((item) => item.textContent ?? "")) ?? "", /9:16/);
      await active("Основной");
      await page.keyboard.press("Escape");
      await page.locator(`header button[title="${sampleCopy}"]`).click();
      await active(sampleCopy);
      await page.reload({ waitUntil: "domcontentloaded" });
      await active(sampleCopy);
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      const displayed = await page.waitForSelector(`${preview} hyperframes-player`, {
        visible: true,
      });
      assert.ok(displayed);
      await openVoice();
      await page.waitForSelector("text/Вариант · ash ·");
      await closeVoice();
      await page.locator(variantTrigger).click();
      await clickMenuItem("Переименовать");
      await page.locator(variantName).fill(renamedCopy);
      await page.locator(submit).click();
      await active(renamedCopy);
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      assert.equal(await displayed.evaluate((player) => player.isConnected), true);

      const confirmation = '[role="alertdialog"]';
      await page.locator(variantTrigger).click();
      await clickMenuItem("Удалить");
      await page.locator(`${confirmation} button:first-of-type`).click();
      await page.waitForSelector(confirmation, { hidden: true });
      await active(renamedCopy);
      await page.locator(variantTrigger).click();
      await clickMenuItem("Удалить");
      const confirm = page.locator(`${confirmation} button:last-of-type`);
      assert.match(
        await (await confirm.waitHandle()).evaluate((button) => button.textContent ?? ""),
        /Удалить вариант/,
      );
      await confirm.click();
      await page.waitForSelector(confirmation, { hidden: true });
      await active("Основной");
      await page.waitForSelector(`header button[title="${sampleVariant}"]`);
      assert.equal(await page.$(`header button[title="${renamedCopy}"]`), null);
      await page.locator(variantTrigger).click();
      const menu = await page.$eval('[role="menu"]', (element) => element.textContent ?? "");
      assert.ok(!menu.includes("Удалить"));
    },
    { gates: variantGates },
  );
}
