import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import type { Studio } from "../fixtures/studio";
import { checkLessonPlayback } from "./lesson-player";
import { manualProjectFolder } from "../fixtures/selectors";

export async function confirmTemplate(page: Page) {
  const useTemplate = await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Использовать шаблон" && !button.disabled,
    ),
  );
  const confirm = useTemplate.asElement();
  assert.ok(confirm);
  await (await confirm.toElement("button")).click();
}

export async function checkTemplates({ check, origin, folder }: Studio) {
  await check(
    "Lesson clock synchronizes nested clips, answers and captions on seek",
    checkLessonPlayback,
    { restoreFolder: false },
  );
  const galleryFolder = await mkdtemp(join(folder, "gallery-"));
  try {
    await check(
      "Project templates play in the gallery and populate a new project",
      async (page) => {
        await page.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "no-preference" },
        ]);
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        const gallery = () => page.locator('button[aria-label="Выбрать шаблон"]').click();
        const figures = 'button[aria-label="Цифры"]';
        const closeGallery = 'button[aria-label="Закрыть галерею"]';
        const hoverPlayer = `${figures} hyperframes-player`;
        for (const format of ["16:9", "9:16"]) {
          const formatRadio = `input[name="launch-format"][value="${format}"]`;
          await page.locator(`label:has(${formatRadio})`).click();
          await page.waitForSelector(`${formatRadio}:checked`);
          await gallery();
          await page.waitForFunction(
            (selector, portrait) => {
              const poster = document.querySelector<HTMLImageElement>(selector);
              return (
                poster &&
                poster.naturalWidth > 0 &&
                (portrait
                  ? poster.naturalHeight > poster.naturalWidth
                  : poster.naturalWidth > poster.naturalHeight)
              );
            },
            {},
            `${figures} img`,
            format === "9:16",
          );
          await page.hover(`${figures} img`);
          await page.waitForFunction(
            (selector, format) => {
              const player = document.querySelector<
                HTMLElement & { currentTime: number; muted: boolean }
              >(selector);
              const source = player?.getAttribute("src");
              return (
                player &&
                source &&
                new URL(source, location.href).searchParams.get("format") === format &&
                player.muted &&
                player.currentTime > 0.15 &&
                player.parentElement &&
                getComputedStyle(player.parentElement).opacity === "1"
              );
            },
            {},
            hoverPlayer,
            format,
          );
          await page.hover('[data-slot="dialog-title"]');
          await page.waitForSelector(hoverPlayer, { hidden: true });

          if (format === "16:9") {
            await page.keyboard.press("Escape");
            await page.waitForSelector(closeGallery, { hidden: true });
          }
        }
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await page.click(figures);
        const playPreview = 'button[aria-label="Воспроизвести превью"]:enabled';
        await page.locator(playPreview).click();
        const frame = page
          .frames()
          .find((frame) => frame.url().includes("/templates/figures/preview"));
        assert.ok(frame);
        await frame.waitForFunction(() => {
          const scene = document.querySelector("#scene-2");
          return (
            scene &&
            getComputedStyle(scene).visibility === "visible" &&
            getComputedStyle(scene).display !== "none"
          );
        });
        await page.locator('button[aria-label="Приостановить превью"]').click();
        const back = await page.waitForFunction(() =>
          Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "К шаблонам",
          ),
        );
        const backButton = back.asElement();
        assert.ok(backButton);
        await (await backButton.toElement("button")).click();
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "Цифры",
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(closeGallery, { hidden: true });
        await gallery();
        await page.waitForSelector('button[aria-label="Начальный проект"]');
        assert.equal(await page.$(`${figures}[aria-current="true"]`), null);
        await page.focus('button[aria-label="Начальный проект"]');
        await page.keyboard.press("Tab");
        assert.equal(
          await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
          "Яркий анонс",
        );
        async function replaceField(selector: string, value: string) {
          await page.click(selector);
          await page.keyboard.down("Control");
          await page.keyboard.press("a");
          await page.keyboard.up("Control");
          await page.keyboard.sendCharacter(value);
        }
        await page.locator('button[aria-label="Линейный график"]').click();
        const chartField = 'textarea[name="series"]';
        await page.waitForSelector(chartField, { visible: true });
        await replaceField(chartField, "Одна строка");
        await page.waitForFunction(() =>
          document
            .querySelector('[data-slot="dialog-content"] [role="alert"]')
            ?.textContent?.includes("от 2 до 12"),
        );
        const useDisabled = await page.evaluate(() =>
          Array.from(document.querySelectorAll("button")).some(
            (button) => button.textContent?.trim() === "Использовать шаблон" && button.disabled,
          ),
        );
        assert.equal(useDisabled, true);
        await replaceField(chartField, "Январь\t5\nФевраль\t18");
        const chartFrame = await page.waitForFrame(
          (frame) =>
            frame.url().includes("/templates/editorial-chart/preview") &&
            frame.url().includes("config="),
        );
        await chartFrame.waitForFunction(() =>
          document.querySelector("svg")?.textContent?.includes("Февраль"),
        );
        await page.locator('button[aria-label="К шаблонам"]').click();
        await page.click(figures);
        await page.locator('[aria-label="Сцена шаблона"]').click();
        await page.locator('[role="option"][id$="-option-2"]').click();
        const secondValue = 'input[name="scene-2-title"]';
        await page.waitForSelector(secondValue, { visible: true });
        await replaceField(secondValue, "+42%");
        const customized = await page.waitForFrame(
          (frame) =>
            frame.url().includes("/templates/figures/preview") && frame.url().includes("config="),
        );
        await customized.waitForFunction(() => {
          const scene = document.querySelector("#scene-2");
          return (
            scene?.querySelector("h1")?.textContent === "+42%" &&
            getComputedStyle(scene).visibility === "visible" &&
            getComputedStyle(scene).display !== "none"
          );
        });
        await confirmTemplate(page);
        await page.locator('button[aria-label="Выбрать шаблон, текущий Цифры"]').wait();
        await page.locator(manualProjectFolder).click();
        await page.locator("#manual-project-path input").fill(galleryFolder);
        await page.keyboard.press("Enter");
        await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
        const html = await readFile(join(galleryFolder, "index.html"), "utf8");
        assert.match(html, /12 480/);
        assert.match(html, /<h1>\+42%<\/h1>/);
        assert.match(html, /data-width="1080" data-height="1920"/);
      },
      { freshFolder: galleryFolder },
    );
  } finally {
    await rm(galleryFolder, { recursive: true, force: true });
  }
}
