import assert from "node:assert/strict";
import type { Studio } from "../fixtures/studio";

import {
  loader,
  preview,
  play,
  sidebar,
  sidePanel,
  backdrop,
  manualProjectFolder,
} from "../fixtures/selectors";
export async function checkWorkspace({ check, origin, folder }: Studio) {
  await check("Workspace panels resize with pointer and keyboard", async (page) => {
    const widthHandle = '[role="separator"][aria-label="Изменить ширину чата и монтажной области"]';
    const heightHandle =
      '[role="separator"][aria-label="Изменить высоту предпросмотра и таймлайна"]';
    const timeline = 'section[aria-label="Таймлайн"]';
    const chat = ".bestgen-chat";
    const size = (selector: string, dimension: "width" | "height") =>
      page.$eval(selector, (element, axis) => element.getBoundingClientRect()[axis], dimension);

    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    await page.waitForSelector(timeline, { visible: true });
    const workspace = '[data-slot="resizable"][aria-label="Ширина панелей студии"]';
    assert.equal(
      await page.$eval(workspace, (group) => getComputedStyle(group).borderTopWidth),
      "0px",
    );
    for (const selector of [preview, timeline, chat]) {
      assert.equal(
        await page.$eval(selector, (panel) => getComputedStyle(panel.parentElement!).paddingTop),
        "0px",
      );
    }
    const initialChatWidth = await size(chat, "width");
    const initialPreviewWidth = await size(preview, "width");
    const handle = await page.waitForSelector(widthHandle, { visible: true });
    const bounds = await handle?.boundingBox();
    assert.ok(bounds);
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(
      (selector, width) =>
        document.querySelector(selector)!.getBoundingClientRect().width > width + 50,
      {},
      chat,
      initialChatWidth,
    );
    const previewWidth = await size(preview, "width");
    assert.ok(previewWidth < initialPreviewWidth - 50);
    assert.equal(previewWidth, await size(timeline, "width"));

    const initialTimelineHeight = await size(timeline, "height");
    const initialPreviewHeight = await size(preview, "height");
    await page.focus(heightHandle);
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(
      (selector, height) =>
        document.querySelector(selector)!.getBoundingClientRect().height > height,
      {},
      timeline,
      initialTimelineHeight,
    );
    assert.ok((await size(preview, "height")) < initialPreviewHeight);

    const chatWidth = await size(chat, "width");
    const timelineHeight = await size(timeline, "height");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(timeline, { visible: true });
    assert.ok(Math.abs((await size(chat, "width")) - chatWidth) < 1);
    assert.ok(Math.abs((await size(timeline, "height")) - timelineHeight) < 1);

    await page.setViewport({ width: 445, height: 630 });
    await page.waitForSelector(widthHandle, { hidden: true });
    await page.waitForSelector(heightHandle, { hidden: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  });

  await check("Sidebar switches panels without closing or undimming the editor", async (page) => {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    await page.waitForSelector(loader, { hidden: true });
    const trigger = (name: string) => `${sidebar} button[aria-label="${name}"]`;
    const previewBounds = () =>
      page.$eval(preview, (element) => {
        const { x, width } = element.getBoundingClientRect();
        return { x, width };
      });
    const originalBounds = await previewBounds();
    await page.click(trigger("Проекты"));
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 1,
      {},
      backdrop,
    );
    const panel = await page.waitForSelector(sidePanel);
    assert.ok(panel, "Projects panel did not open");
    const position = () =>
      panel.evaluate((element) => {
        const { x, y, width } = element.getBoundingClientRect();
        return { x, y, width };
      });
    const originalPosition = await position();
    await panel.evaluate((element) => {
      const observer = new MutationObserver(() => {
        if (!element.hasAttribute("data-open")) element.setAttribute("data-smoke-closed", "");
      });
      observer.observe(element, { attributeFilter: ["data-open"] });
    });
    for (const section of ["Библиотека", "Файлы проекта", "Проекты"]) {
      await page.click(trigger(section));
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "true",
        {},
        trigger(section),
      );
      const intact: boolean = await panel.evaluate(
        (element, shade) =>
          element.isConnected &&
          !element.hasAttribute("data-smoke-closed") &&
          Number(getComputedStyle(document.querySelector(shade)!).opacity) === 1,
        backdrop,
      );
      assert.equal(intact, true, `${section} closed the panel or cleared the backdrop`);
      assert.deepEqual(await position(), originalPosition, `${section} moved the panel`);
      assert.deepEqual(await previewBounds(), originalBounds);
      const action = {
        Библиотека: 'button[aria-label="Подключить библиотеку"]',
        "Файлы проекта": 'button[aria-label="В Проводнике"]',
        Проекты: 'button[aria-label="Открыть папку"]',
      }[section];
      await page.waitForSelector(`${sidePanel} ${action}`, { visible: true });
    }
    await page.keyboard.press("Escape");
    await page.waitForSelector(sidePanel, { hidden: true });
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 0,
      {},
      backdrop,
    );

    await page.setViewport({ width: 390, height: 740 });
    await page.locator(trigger("Проекты")).click();
    await page.locator(`${sidePanel} button[aria-label="Открыть папку"]`).click();
    const projectDialog = '[data-slot="dialog-content"]:has(button[aria-label="Выбрать шаблон"])';
    await page.waitForSelector(projectDialog, { visible: true });
    assert.ok(
      await page.$eval(projectDialog, (dialog) => {
        const { left, right } = dialog.getBoundingClientRect();
        return left > 0 && right < innerWidth && dialog.scrollWidth <= dialog.clientWidth;
      }),
      "Open project dialog overflows the narrow viewport",
    );
    const manualPath = `${projectDialog} #manual-project-path input`;
    await page.locator(manualProjectFolder).click();
    await page.waitForFunction(
      (selector) => document.querySelector(selector) === document.activeElement,
      {},
      manualPath,
    );
    await page.locator(manualPath).fill(folder);
    await page.locator(`${projectDialog} button[type="submit"]`).click();
    await page.waitForSelector(projectDialog, { hidden: true });
  });
}
