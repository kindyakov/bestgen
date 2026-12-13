import assert from "node:assert/strict";
import type { Studio } from "../fixtures/studio";
import { loader } from "../fixtures/selectors";
import { idleChat } from "../fixtures/requests";

const composer = '[data-slot="composer"] [contenteditable="true"]';

export async function checkChatWorkspace({ check, origin }: Studio) {
  await check(
    "Chat expands in place and opens each project document",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(composer).fill("Черновик для правки");
      const expand = 'button[aria-label="Развернуть чат"]';
      const menu = 'button[aria-label="Документы ролика"]';
      await page.locator(expand).click();
      await page.waitForFunction(
        () => document.querySelector(".bestgen-chat")?.clientWidth === innerWidth,
      );
      for (const label of ["Сценарий", "Дизайн", "Озвучка"]) {
        await page.locator(menu).click();
        await page.waitForSelector('[role="menuitem"]', { visible: true });
        const items = await page.$$('[role="menuitem"]');
        const labels = await Promise.all(
          items.map((item) => item.evaluate((el) => el.textContent?.trim())),
        );
        assert.deepEqual(labels, ["Сценарий", "Дизайн", "Озвучка"]);
        await items[labels.indexOf(label)]!.click();
        await page.waitForFunction(
          (name) =>
            document
              .querySelector('[role="dialog"][data-open] header')
              ?.textContent?.includes(name),
          {},
          label,
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="dialog"][data-open]', { hidden: true });
        assert.ok(await page.$('button[aria-label="Свернуть чат"]'));
      }
      await page.focus(menu);
      await page.keyboard.press("Enter");
      await page.waitForSelector('[role="menuitem"]', { visible: true });
      await page.keyboard.press("Escape");
      await page.waitForFunction((s) => document.activeElement?.matches(s), {}, menu);
      await page.keyboard.press("Escape");
      await page.waitForSelector(expand);
      assert.equal(await page.$eval(composer, (el) => el.textContent), "Черновик для правки");
    },
    { chat: { ...idleChat, running: true } },
  );
}
