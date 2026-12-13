import assert from "node:assert/strict";
import type { Studio } from "../fixtures/studio";
import { loader, preview, play } from "../fixtures/selectors";

export async function checkTimeline({ check, origin }: Studio) {
  await check(
    "Timeline selection, properties and a rejected edit keep the editor in place",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const panel = 'section[aria-label="Таймлайн"]';
      const clip = `${panel} [data-clip="true"][data-clip-start="0"]`;
      const properties = '[data-slot="popover-content"][data-open]';
      const duration = `${properties} input[aria-label="Длительность, с"]`;
      await page.waitForSelector(clip, { visible: true });
      const geometry = () =>
        page.$eval(panel, (section) => {
          const { y, height, x } = section.getBoundingClientRect();
          const firstClip = section.querySelector('[data-clip="true"][data-clip-start="0"]')!;
          return { y, height, gutter: firstClip.getBoundingClientRect().x - x };
        });
      const before = await geometry();
      await page.locator(clip).click();
      assert.deepEqual(await geometry(), before, "Selecting a clip changed the timeline geometry");
      const propertiesButton = `${panel} button[aria-label="Свойства клипа"]`;
      assert.equal(
        await page.$eval(propertiesButton, (button) => {
          const bounds = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button);
          const contents = range.getBoundingClientRect();
          return contents.left > bounds.left && contents.right < bounds.right;
        }),
        true,
        "The properties icon and label overflow their button",
      );
      await page.locator(propertiesButton).click();
      await page.waitForSelector(duration, { visible: true });
      assert.deepEqual(
        await geometry(),
        before,
        "Opening properties changed the timeline geometry",
      );
      await page.locator(duration).fill("9");
      await page.keyboard.press("Tab");
      await page.click(`${properties} button[type="submit"]`);
      await page.waitForSelector(`${panel} [role="alert"]`, { visible: true });
      assert.match(
        await page.$eval(`${panel} [role="alert"]`, (error) => error.textContent ?? ""),
        /Клип должен находиться внутри длительности композиции/,
      );
      assert.deepEqual(await geometry(), before, "Error changed the timeline geometry");
      assert.ok(before.gutter <= 48, `The first clip starts after ${before.gutter}px of gutter`);
      await page.keyboard.press("Escape");
      await page.waitForSelector(properties, { hidden: true });
      assert.deepEqual(
        await geometry(),
        before,
        "Closing properties changed the timeline geometry",
      );
      await page.waitForSelector(play, { visible: true });
      const activePlayer = `${preview} hyperframes-player:not([inert])`;
      const soundButton = `${preview} button[aria-label="Звук предпросмотра"]`;
      const slider = 'input[aria-label="Громкость предпросмотра"]';
      assert.equal(await page.$(slider), null, "Volume slider takes up playback toolbar space");
      await page.locator(soundButton).click();
      await page.waitForSelector(slider);
      await page.focus(slider);
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowRight");
      const sound = () =>
        page.$eval(activePlayer, (element) => {
          const player = element as HTMLElement & { muted: boolean; volume: number };
          return { muted: player.muted, volume: player.volume };
        });
      assert.deepEqual(await sound(), { muted: false, volume: 0.01 });
      await page.locator('button[aria-label="Выключить звук"]').click();
      assert.deepEqual(await sound(), { muted: true, volume: 0.01 });
      await page.keyboard.press("Escape");
      await page.waitForSelector(slider, { hidden: true });

      const trackHidden = `${panel} button[aria-label^="Show track"]`;
      const trackVisible = `${panel} button[aria-label^="Hide track"]`;
      async function toggleTrack(button: string, shown: string, hidden: boolean) {
        const oldPlayer = await page.$(activePlayer);
        assert.ok(oldPlayer);
        await page.locator(button).click();
        await page.waitForSelector(shown, { visible: true });
        await page.waitForFunction((previous) => !previous.isConnected, {}, oldPlayer);
        await page.waitForSelector(activePlayer, { visible: true });
        const frame = page.frames().find((frame) => frame.url().includes("/preview/"));
        assert.ok(frame);
        await frame.waitForFunction(
          (hide) => {
            const firstClip = document.querySelector('.clip[data-start="0"]');
            if (!firstClip || firstClip.hasAttribute("data-hidden") !== hide) return false;
            const style = getComputedStyle(firstClip);
            return (style.display === "none" || style.visibility === "hidden") === hide;
          },
          {},
          hidden,
        );
      }
      await toggleTrack(trackVisible, trackHidden, true);
      assert.deepEqual(await sound(), { muted: true, volume: 0.01 });
      await toggleTrack(trackHidden, trackVisible, false);
    },
  );
}
