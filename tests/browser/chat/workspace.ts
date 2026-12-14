import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Studio } from "../fixtures/studio";
import { loader, transcript } from "../fixtures/selectors";
import { idleChat } from "../fixtures/requests";

const composer = '[data-slot="composer"] [contenteditable="true"]';

export async function checkChatWorkspace({ check, origin }: Studio) {
  await check(
    "Fullscreen chat covers the timeline and dismisses open clip properties",
    async (page) => {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.waitForSelector(transcript, { visible: true });
      await page.waitForSelector(composer, { visible: true });
      const timeline = ".bestgen-timeline";
      await page.locator(`${timeline} [data-clip="true"][data-clip-start="0"]`).click();
      await page.locator(`${timeline} button[aria-label="Свойства клипа"]`).click();
      const close = 'button[aria-label="Закрыть свойства клипа"]';
      await page.waitForSelector(close, { visible: true });
      await page.locator('button[aria-label="Развернуть чат"]').click();
      await page.waitForSelector('button[aria-label="Свернуть чат"]', { visible: true });
      await page.waitForSelector(close, { hidden: true });
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation.playState === "running" &&
                Number.isFinite(animation.effect?.getComputedTiming().endTime),
            )
            .map((animation) => animation.finished.catch(() => {})),
        );
      });
      const clip = await page.$eval(timeline, (el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      });
      // Inert layers can paint above the chat while passing a pointer hit test.
      const actual = await page.screenshot({ clip });
      const mask = await page.addStyleTag({ content: ".bestgen-timeline {opacity:0!important}" });
      const withoutTimeline = await page.screenshot({ clip });
      await mask.evaluate((el) => el.remove());
      if (!Buffer.from(actual).equals(withoutTimeline)) {
        const snapshots = await mkdtemp(join(tmpdir(), "bestgen-fullscreen-mismatch-"));
        await Promise.all([
          Bun.write(join(snapshots, "actual.png"), actual),
          Bun.write(join(snapshots, "without-timeline.png"), withoutTimeline),
        ]);
        assert.fail(`Timeline pixels leaked into fullscreen chat. Screenshots: ${snapshots}`);
      }
    },
  );
  await check(
    "Chat expands in place and opens each project document",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(composer).fill("Черновик для правки");
      const expand = 'button[aria-label="Развернуть чат"]';
      const menu = 'button[aria-label="Документы ролика"]';
      const heights = await page.evaluate(() => [
        document.querySelector(".bestgen-chat > header")!.clientHeight,
        document.querySelector('[aria-label="Предпросмотр композиции"] > div')!.clientHeight,
      ]);
      assert.equal(heights[0], heights[1]);
      await page.locator(expand).click();
      await page.waitForFunction(
        () => document.querySelector(".bestgen-chat")?.clientWidth === innerWidth,
      );
      const widthMenu = 'button[aria-label="Ширина чата"]';
      const measure = () =>
        page.evaluate(() => [
          document.querySelector('[data-slot="conversation-content"]')!.clientWidth,
          document.querySelector('[data-slot="composer"]')!.parentElement!.clientWidth,
        ]);
      assert.deepEqual(await measure(), [1120, 1120]);
      let selected = "Широкая";
      for (const [label, expected] of [
        ["Широкая", 1120],
        ["Полная", 0],
        ["Комфортная", 768],
      ] as const) {
        await page.locator(widthMenu).click();
        await page.waitForSelector('[role="menuitemradio"]', { visible: true });
        const options = await page.$$('[role="menuitemradio"]');
        const labels = await Promise.all(
          options.map((item) => item.evaluate((el) => el.textContent?.trim())),
        );
        assert.deepEqual(labels, ["Комфортная", "Широкая", "Полная"]);
        const marked = await page.$$eval('[role="menuitemradio"]', (rows) =>
          rows
            .filter((row) =>
              row.querySelector('[data-slot="menu-item-indicator"]')?.checkVisibility(),
            )
            .map((row) => [row.textContent?.trim(), row.getAttribute("aria-checked")]),
        );
        assert.deepEqual(marked, [[selected, "true"]]);
        await options[labels.indexOf(label)]!.click();
        selected = label;
        await page.waitForSelector('[role="menuitemradio"]', { hidden: true });
        const [history, input] = await measure();
        if (expected) assert.deepEqual([history, input], [expected, expected]);
        else assert.ok(history! > 1450 && input! > 1450);
      }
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
      assert.equal(await page.$(widthMenu), null);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(expand).click();
      await page.waitForSelector(widthMenu);
      assert.deepEqual(await measure(), [768, 768]);
    },
    { chat: { ...idleChat, running: true } },
  );
}
