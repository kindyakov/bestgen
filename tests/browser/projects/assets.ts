import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { ctrlClickProjectFile } from "./file-links";
import { idleChat, fixturePng } from "../fixtures/requests";
import { silentMp3 } from "../fixtures/silent-mp3";
import type { Studio } from "../fixtures/studio";
import { loader, sidebar, sidePanel, transcript } from "../fixtures/selectors";

export async function checkAssets({ check, origin, folder }: Studio) {
  const audioFolder = join(folder, "assets", "narration");
  await mkdir(audioFolder, { recursive: true });
  await Promise.all([
    writeFile(join(audioFolder, "intro.mp3"), silentMp3(80)),
    writeFile(join(audioFolder, "reply 2.mp3"), silentMp3(120)),
  ]);
  await check(
    "Generated audio links play separate files inside the studio",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      await ctrlClickProjectFile(
        page,
        `${transcript} a[href="/assets/narration/reply%202.mp3"]`,
        "/assets/narration/reply%202.mp3",
      );
      const dialog = '[role="dialog"][data-open]';
      const audio = `${dialog} audio[aria-label="Воспроизведение записи"]`;
      const expectAudio = async (label: string, file: string) => {
        assert.equal(await page.$eval(`${dialog} h2`, (element) => element.textContent), label);
        const player = await page.waitForSelector(audio, { visible: true });
        assert.ok(player);
        await player.evaluate(async (element, expectedFile) => {
          const media = element as HTMLAudioElement;
          if (!media.src.includes("/api/bestgen/preview/") || !media.src.endsWith(expectedFile)) {
            throw new Error(`Unexpected source: ${media.src}`);
          }
          await media.play();
        }, `/assets/narration/${file}`);
        await page.waitForFunction(
          (selector) =>
            (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0.1,
          {},
          audio,
        );
        assert.equal(page.url(), workspaceUrl);
        return player;
      };

      await page.locator(`${transcript} a[href="/assets/narration/intro.mp3"]`).click();
      const intro = await expectAudio("Вступление", "intro.mp3");
      await page.click(`${dialog} button[aria-label="Закрыть аудиоплеер"]`);
      await page.waitForSelector(audio, { hidden: true });
      assert.equal(await intro.evaluate((element) => (element as HTMLAudioElement).paused), true);

      const replyLink = await page.waitForSelector(
        `${transcript} a[href="/assets/narration/reply%202.mp3"]`,
      );
      assert.ok(replyLink);
      await replyLink.focus();
      await page.keyboard.press("Enter");
      await expectAudio("Ответ", "reply%202.mp3");
      await page.keyboard.press("Escape");
      await page.waitForSelector(audio, { hidden: true });
      assert.equal(await replyLink.evaluate((element) => element === document.activeElement), true);

      await page.locator(`${transcript} a[href="/assets/narration/missing.mp3"]`).click();
      await page.waitForSelector(`${dialog} [role="alert"]`, { visible: true });
      assert.equal(await page.$(audio), null);
      assert.equal(page.url(), workspaceUrl);
    },
    {
      chat: {
        ...idleChat,
        messages: [
          {
            id: "generated-audio-links",
            role: "agent",
            text: "[Вступление](./assets/narration/intro.mp3) · [Ответ](./assets/narration/reply%202.mp3) · [Старая запись](./assets/narration/missing.mp3)",
          },
        ],
      },
    },
  );

  const longAssetName = `${"0123456789abcdef".repeat(6)}.png`;
  await Promise.all([
    writeFile(join(folder, "assets", longAssetName), fixturePng),
    writeFile(join(folder, "assets", "sidebar.png"), fixturePng),
    writeFile(join(folder, "assets", "notes.md"), "Текст заметки о ролике"),
    Bun.write(
      join(folder, "assets", "sidebar.webm"),
      Bun.file(new URL("../fixtures/solid-color.webm", import.meta.url)),
    ),
  ]);
  const imageFromAnotherStudioPort = new URL("/assets/sidebar.png", origin);
  imageFromAnotherStudioPort.port = imageFromAnotherStudioPort.port === "3030" ? "3031" : "3030";
  await check(
    "Chat project image links open inside the studio",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      const imageLink = `${transcript} a[href="${origin}/assets/sidebar.png"]`;
      await ctrlClickProjectFile(page, imageLink, "/assets/sidebar.png");
      const image = '[role="dialog"][data-open] img[alt="sidebar.png"]';
      for (const link of [imageLink, `${transcript} a[href="${imageFromAnotherStudioPort}"]`]) {
        await page.locator(link).click();
        await page.waitForFunction(
          (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
          {},
          image,
        );
        assert.equal(page.url(), workspaceUrl);
        await page.keyboard.press("Escape");
        await page.waitForSelector(image, { hidden: true });
      }
    },
    {
      chat: {
        ...idleChat,
        messages: [
          {
            id: "project-image-link",
            role: "agent",
            text: `[Изображение](${origin}/assets/sidebar.png) · [Изображение из старой сессии](${imageFromAnotherStudioPort})`,
          },
        ],
      },
    },
  );
  await check(
    "Project files open inside the studio and accept images across the panel",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(`${sidebar} button[aria-label="Файлы проекта"]`).click();
      const explorer = `${sidePanel} header button[aria-label="В Проводнике"]`;
      await page.waitForSelector(explorer, { visible: true });
      const longAsset = `${sidePanel} button[title="assets/${longAssetName}"]`;
      assert.ok(
        await page.$eval(longAsset, (row) => {
          const label = row.querySelector("span");
          const list = row.closest(".overflow-y-auto, .overflow-auto");
          return (
            label &&
            label.clientWidth > 0 &&
            label.scrollWidth > label.clientWidth &&
            getComputedStyle(label).textOverflow === "ellipsis" &&
            list?.clientWidth === list?.scrollWidth
          );
        }),
        "Long filenames should truncate without scrolling the list horizontally",
      );
      await page.hover(explorer);
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="tooltip"]')].some(
          (tooltip) =>
            tooltip.textContent?.includes("Открыть папку варианта в Проводнике") &&
            tooltip.getBoundingClientRect().height > 0,
        ),
      );
      const explored = page.waitForResponse(
        (response) => response.url().endsWith("/explorer") && response.ok(),
      );
      await page.click(explorer);
      await explored;

      const tabs = (await page.browserContext().pages()).length;
      const fileDialog = '[data-slot="dialog-content"]:has(button[aria-label="Закрыть файл"])';
      const openFile = (name: string) =>
        page.locator(`${sidePanel} button[title="${name}"]`).click();
      const closeFile = async () => {
        await page.locator(`${fileDialog} button[aria-label="Закрыть файл"]`).click();
        await page.waitForSelector(fileDialog, { hidden: true });
      };
      await openFile("assets/sidebar.png");
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
        {},
        `${fileDialog} img`,
      );
      await closeFile();
      await page.locator(`${sidePanel} button[aria-label="Папка assets/narration"]`).click();
      await openFile("assets/narration/intro.mp3");
      await page.waitForFunction(
        (selector) => (document.querySelector<HTMLAudioElement>(selector)?.duration ?? 0) > 0,
        {},
        `${fileDialog} audio`,
      );
      await closeFile();
      await openFile("assets/sidebar.webm");
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLVideoElement>(selector)?.videoWidth),
        {},
        `${fileDialog} video`,
      );
      await closeFile();
      await openFile("assets/notes.md");
      await page.waitForSelector(`${fileDialog} pre`);
      assert.match(
        await page.$eval(`${fileDialog} pre`, (element) => element.textContent ?? ""),
        /Текст заметки о ролике/,
      );
      await closeFile();
      await openFile("index.html");
      await page.waitForSelector(`${fileDialog} pre`);
      const source = await readFile(join(folder, "index.html"), "utf8");
      assert.ok(
        await page.$eval(
          `${fileDialog} pre`,
          (element, expected) => element.textContent === expected,
          source,
        ),
        "The file viewer displayed the compiled composition instead of the authored HTML",
      );
      await closeFile();
      assert.equal((await page.browserContext().pages()).length, tabs);

      await page.$eval(`${sidePanel} header`, (header) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([Uint8Array.of(137, 80, 78, 71)], "dropped.png", { type: "image/png" }),
        );
        header.dispatchEvent(
          new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }),
        );
        header.dispatchEvent(
          new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
        );
      });
      await page.waitForSelector(`${sidePanel} button[title="assets/dropped.png"]`, {
        visible: true,
      });
    },
  );
}
