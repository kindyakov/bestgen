import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ctrlClickProjectFile } from "./file-links";
import { idleChat } from "../fixtures/requests";
import type { Studio } from "../fixtures/studio";
import { loader, sidebar, sidePanel, transcript, fullscreenTable } from "../fixtures/selectors";

export async function checkDocuments({ check, origin, folder }: Studio) {
  const narrationText = "**Сегодня** отправляемся к морю.";
  const scenarioText = [
    "## Вокзал",
    "",
    "- Первая сцена",
    "",
    "| Кадр | Длительность |",
    "| --- | --- |",
    ...Array.from({ length: 18 }, (_, index) => `| Кадр ${index + 1} | 5 секунд |`),
  ].join("\n");
  const scenarioFile = join(folder, "scenario.md");
  await Promise.all([
    writeFile(join(folder, "narration.md"), narrationText),
    writeFile(scenarioFile, scenarioText),
  ]);
  await check(
    "Chat document links open formatted Markdown and preserve edits across views",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      await ctrlClickProjectFile(
        page,
        `${transcript} a[href="/scenario.md#L1"]`,
        "/scenario.md#L1",
      );
      assert.equal(page.url(), workspaceUrl);
      const dialog = '[role="dialog"][data-open]';
      const activePanel = `${dialog} [role="tabpanel"][data-selected]`;
      const tabs = `${dialog} [role="tablist"][aria-label="Режим документа"]`;
      const previewTab = `${tabs} [role="tab"]:first-child`;
      const editTab = `${tabs} [role="tab"]:last-child`;
      const expectDocument = async (label: string, value: string) => {
        const editor = `${dialog} textarea[aria-label="${label}"]`;
        await page.waitForSelector(editor, { visible: true });
        await page.waitForFunction(
          (selector, text) => document.querySelector<HTMLTextAreaElement>(selector)?.value === text,
          {},
          editor,
          value,
        );
        assert.equal(page.url(), workspaceUrl);
      };

      await page.locator(`${transcript} a[href="/narration.md"]`).click();
      const emphasis = `${activePanel} [data-streamdown="strong"]`;
      await page.waitForSelector(emphasis, { visible: true });
      assert.equal(await page.$eval(emphasis, (element) => element.textContent), "Сегодня");
      assert.equal(await page.$(`${dialog} textarea`), null);
      await page.click(`${dialog} button[aria-label="Закрыть документ"]`);
      await page.waitForSelector(dialog, { hidden: true });

      const scenario = await page.waitForSelector(`${transcript} a[href="/scenario.md#L1"]`);
      assert.ok(scenario);
      await scenario.focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(`${activePanel} table`, { visible: true });
      assert.equal(
        await page.$eval(`${activePanel} h2`, (element) => element.textContent),
        "Вокзал",
      );
      assert.equal(
        await page.$eval(activePanel, (panel) => {
          const dialog = panel.closest('[role="dialog"]')!;
          const content = panel.firstElementChild!;
          return (
            getComputedStyle(panel).backgroundColor === getComputedStyle(dialog).backgroundColor &&
            getComputedStyle(content).backgroundColor === "rgba(0, 0, 0, 0)" &&
            content.getBoundingClientRect().left > panel.getBoundingClientRect().left
          );
        }),
        true,
        "The Markdown surface must span the dialog with inset content",
      );
      assert.equal(
        await page.$eval(`${activePanel} table`, (table) => {
          const viewport = table.parentElement!;
          return viewport.scrollHeight === viewport.clientHeight;
        }),
        true,
        "The table has a nested vertical scrollbar",
      );
      await page.click(`${activePanel} button[title="View fullscreen"]`);
      const expanded = `${dialog} ${fullscreenTable}`;
      await page.waitForSelector(expanded, { visible: true });
      assert.equal(
        await page.$eval(expanded, (element) => {
          const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          const { width, height } = element.getBoundingClientRect();
          return element.contains(hit) && width === innerWidth && height === innerHeight;
        }),
        true,
        "The expanded table does not cover the document dialog",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(expanded, { hidden: true });
      await page.waitForSelector(`${activePanel} table`, { visible: true });
      await page.focus(previewTab);
      await page.keyboard.press("ArrowRight");
      await expectDocument("Сценарий", scenarioText);
      const draft = `${scenarioText}\n\n## Черновик второй сцены`;
      await page.locator(`${dialog} textarea`).fill(draft);
      await page.locator(previewTab).click();
      const editedHeading = `${activePanel} h2:last-child`;
      await page.waitForSelector(editedHeading, { visible: true });
      assert.equal(
        await page.$eval(editedHeading, (element) => element.textContent),
        "Черновик второй сцены",
      );
      assert.equal(await readFile(scenarioFile, "utf8"), scenarioText);
      await page.keyboard.press("Escape");
      await page.waitForSelector(dialog, { hidden: true });

      await page.click(`${sidebar} button[aria-label="Файлы проекта"]`);
      await page
        .locator(`${sidePanel} button[aria-haspopup="dialog"]`)
        .filter((button) => button.textContent?.trim() === "scenario.md")
        .click();
      await page.waitForSelector(editedHeading, { visible: true });
      await page.locator(editTab).click();
      await expectDocument("Сценарий", draft);
      await page.keyboard.down("Control");
      await page.keyboard.press("s");
      await page.keyboard.up("Control");
      await page.waitForSelector(`${dialog} [role="status"]`, { visible: true });
      assert.equal(await readFile(scenarioFile, "utf8"), draft);
    },
    {
      chat: {
        ...idleChat,
        messages: [
          {
            id: "document-links",
            role: "agent",
            text: "Подготовил [текст озвучки](./narration.md) и [посекундный сценарий](./scenario.md#L1).",
          },
        ],
      },
    },
  );
}
