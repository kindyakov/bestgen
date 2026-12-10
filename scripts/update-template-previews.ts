import assert from "node:assert/strict";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import {
  projectTemplateCatalog,
  projectTemplatePosterFile,
  projectTemplatePreview,
} from "../apps/server/src/features/projects/project-templates";
import { projectFormats } from "../apps/server/src/features/projects/starter-composition";
import { resolveRenderBrowser } from "../packages/hyperframes/src/render";
import {
  collectTemplatePosterManifest,
  templatePosterDirectory,
  templatePosterManifestPath,
  templateSourceHash,
} from "./template-preview-artifacts";

const origin = new URL(process.env.BESTGEN_TEST_STUDIO_URL ?? "http://127.0.0.1:3030").origin;
const { templates } = (await (await fetch(`${origin}/api/bestgen/projects/templates`)).json()) as {
  templates: { id: string; previewUrls: Record<(typeof projectFormats)[number], string> }[];
};
const executablePath = process.env.BESTGEN_TEST_BROWSER ?? (await resolveRenderBrowser());
const browser = await puppeteer.launch({
  executablePath,
  headless: /chrome-headless-shell(?:\.exe)?$/i.test(executablePath) ? "shell" : true,
});
const posters = new Map<string, Uint8Array>();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.evaluateOnNewDocument((studioOrigin) => {
    if (location.origin !== studioOrigin || window.parent !== window) return;
    localStorage.setItem(
      "bestgen.workspace",
      JSON.stringify({ state: { activeFolder: null, recentFolders: ["."] }, version: 0 }),
    );
  }, origin);
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  for (const format of projectFormats) {
    if (format === "16:9") {
      await page.locator('button[aria-label="Формат нового проекта"]').click();
      const option = (
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((item) =>
            item.textContent?.includes("Горизонтальный"),
          ),
        )
      ).asElement();
      assert.ok(option);
      await option.evaluate((item) => {
        if (!(item instanceof HTMLElement)) throw new Error("Не найден пункт формата.");
        item.click();
      });
    }
    await page.locator('button[aria-label="Выбрать шаблон"]').click();
    for (const { id, name, duration } of projectTemplateCatalog) {
      const path = templates.find((template) => template.id === id)?.previewUrls[format];
      assert.ok(path, `Шаблон ${id} отсутствует в запущенной студии.`);
      const url = new URL(path, origin).href;
      const source = await fetch(url);
      assert.equal(source.status, 200);
      assert.equal(
        templateSourceHash(await source.text()),
        templateSourceHash(projectTemplatePreview(id, format)),
        `Запущенная студия отдаёт другую версию шаблона ${id} (${format}).`,
      );
      await page.locator(`button[aria-label=${JSON.stringify(name)}]`).click();
      await page.waitForFunction(() => {
        const player = document.querySelector("hyperframes-player") as
          (HTMLElement & { ready: boolean; assetsReady: boolean }) | null;
        return player?.ready && player.assetsReady;
      });
      const time = Math.min(duration / 2, 3.2);
      await page.evaluate((position) => {
        const player = document.querySelector("hyperframes-player") as
          (HTMLElement & { pause(): void; seek(time: number): void }) | null;
        player?.pause();
        player?.seek(position);
      }, time);
      const frame = page.frames().find((frame) => frame.url() === url);
      assert.ok(frame, `Не загрузился кадр шаблона ${id}.`);
      await page.waitForFunction(
        (position) => {
          const player = document.querySelector("hyperframes-player") as
            (HTMLElement & { currentTime: number }) | null;
          return player && Math.abs(player.currentTime - position) < 0.1;
        },
        {},
        time,
      );
      await frame.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const iframe = await frame.frameElement();
      assert.ok(iframe);
      const file = projectTemplatePosterFile(id, format);
      posters.set(file, await iframe.screenshot({ type: "webp", quality: 87 }));
      const back = (
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "К шаблонам",
          ),
        )
      ).asElement();
      assert.ok(back);
      await (await back.toElement("button")).click();
      process.stdout.write(`${file}\n`);
    }
    await page.keyboard.press("Escape");
    await page.waitForSelector('button[aria-label="Закрыть галерею"]', { hidden: true });
  }
} finally {
  await browser.close();
}

for (const [file, poster] of posters) {
  await Bun.write(join(templatePosterDirectory, file), poster);
}
await Bun.write(
  templatePosterManifestPath,
  `${JSON.stringify(await collectTemplatePosterManifest(), null, 2)}\n`,
);
