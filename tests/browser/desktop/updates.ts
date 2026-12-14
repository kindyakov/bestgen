import assert from "node:assert/strict";
import type { Browser } from "puppeteer-core";
import { agentScript } from "../fixtures/agent-script";
import type { Studio } from "../fixtures/studio";
import { loader } from "../fixtures/selectors";
import type { RunBrowserScenario } from "../selection";

export async function checkUpdateConfirmation(browser: Browser, run: RunBrowserScenario) {
  const content = await agentScript("desktop-update-agent.tsx");
  for (const component of ["button", "toast"]) {
    await run(`Desktop restart requires agent approval via ${component}`, async () => {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="app"></div>');
        await page.addScriptTag({ content, type: "module" });
        await page.waitForSelector('[data-slot="toast-action"]');
        await page.click('[data-slot="toast-action"]');
        await page.waitForSelector('[data-slot="toast"][data-agent-confirm]');
        const press = () =>
          page.evaluate((kind) => Reflect.get(window, "pressRestart")(kind), component);
        assert.deepEqual(await press(), { ok: false, commands: ["prepare_update"] });
        await page.evaluate(() => {
          document.body.dataset.approved = "yes";
        });
        assert.deepEqual(await press(), {
          ok: true,
          commands: ["prepare_update", "install_update"],
        });
      } finally {
        await page.close();
      }
    });
  }
}

export async function checkDesktopUpdates({ check, origin, folder }: Studio) {
  const setupUrl =
    "https://github.com/kindyakov/bestgen/releases/download/v0.1.0-preview.6/Bestgen-windows-x64-setup.exe";
  const currentVersion = "0.1.0-preview.5";
  function mockUpdater(waitForDownload: boolean) {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string, { version }: { version?: string } = {}) {
          if (command === "update_progress") {
            const progress = document.body.dataset.received;
            return progress ? [Number(progress) * 1048576, 400 * 1048576] : null;
          }
          document.body.dataset.command = command + ":" + version;
          if (waitForDownload && command === "prepare_update") {
            await new Promise<void>((ready) => {
              window.addEventListener("download-complete", () => ready(), { once: true });
            });
          }
        },
      },
    });
  }
  const available = {
    status: "available",
    currentVersion,
    version: "0.1.0-preview.6",
    downloadUrl: setupUrl,
  };
  let updateResponse: object = available;
  await check(
    "Desktop startup announces an update and settings can check again",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const notice = '[data-slot="toast"]';
      await page.waitForSelector(notice, { visible: true });
      assert.ok(await page.$('[aria-label="Уведомления"]'));
      const title = await page.$eval(notice, (element) => element.textContent);
      assert.match(title ?? "", /Доступно обновление Bestgen/);
      assert.equal(await page.$(`${notice} a`), null);
      assert.match(title ?? "", /Обновить/);
      for (const theme of ["light", "dark"]) {
        const contrast = await page.$eval(
          '[data-slot="toast-action"]',
          (button, theme) => {
            document.documentElement.dataset.theme = theme;
            function luminance(color: string) {
              const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map((channel) => {
                const x = Number(channel) / 255;
                return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
              });
              return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            }
            const style = getComputedStyle(button);
            const edge = luminance(
              parseFloat(style.borderWidth) ? style.borderColor : style.backgroundColor,
            );
            const panel = luminance(
              getComputedStyle(button.closest('[data-slot="toast"]')!).backgroundColor,
            );
            return (Math.max(edge, panel) + 0.05) / (Math.min(edge, panel) + 0.05);
          },
          theme,
        );
        assert.ok(contrast >= 3, `Toast action contrast in ${theme}: ${contrast}`);
      }
      await page.locator(`${notice} button[aria-label="Закрыть уведомление"]`).click();
      await page.waitForSelector(notice, { hidden: true });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const section = 'section[aria-labelledby="desktop-update-title"]';
      const checkButton = `${section} button`;
      await page.waitForSelector(checkButton, { visible: true });
      assert.equal(
        await page.$eval(
          checkButton,
          (button) => button.getAttribute("aria-label") ?? button.textContent,
        ),
        "Проверить обновления",
      );
      const pressCheck = async () => {
        await page.focus(checkButton);
        await page.keyboard.press("Enter");
      };
      const status = (message: string) =>
        page.waitForFunction(
          (selector, text) => document.querySelector(selector)?.textContent === text,
          {},
          `${section} [role="status"]`,
          message,
        );
      updateResponse = { status: "current", currentVersion };
      await pressCheck();
      await status("У вас актуальная версия.");
      updateResponse = { status: "unavailable", currentVersion };
      await page.locator(checkButton).click();
      await status("Не удалось проверить обновления. Попробуйте ещё раз.");
      updateResponse = available;
      await pressCheck();
      await status("Доступна версия 0.1.0-preview.6.");
      const action = `${section} > button`;
      assert.equal(await page.$eval(action, (button) => button.textContent), "Обновить");
      await page.locator(action).click();
      await status("Не удалось подготовить обновление. Попробуйте ещё раз.");
      assert.equal(await page.$eval(action, (button) => button.textContent), "Повторить загрузку");
      await page.evaluate(() => {
        Object.assign(window, {
          __TAURI_INTERNALS__: {
            invoke: () =>
              Promise.reject("user-data:Перенесите данные из D:\\Studio\\runtime\\Мой проект"),
          },
        });
      });
      await page.locator(action).click();
      await status("Перенесите данные из D:\\Studio\\runtime\\Мой проект");
      assert.equal(await page.$(`${section} [data-agent-confirm]`), null);
      await page.evaluate(mockUpdater, false);
      await page.locator(action).click();
      await page.waitForSelector(`${section} [data-agent-confirm]`);
      await page.waitForSelector('[data-slot="toast"]', { hidden: true });
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "prepare_update:0.1.0-preview.6",
      );
      await page.focus(action);
      await page.keyboard.press("Enter");
      await status("Перезапускаем Bestgen…");
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "install_update:0.1.0-preview.6",
      );
    },
    {
      freshFolder: folder,
      desktopUpdate: {
        installedVersion: currentVersion,
        respond: () => Response.json(updateResponse),
      },
    },
  );

  await check(
    "Desktop notification downloads in the background and waits for a restart click",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.evaluate(mockUpdater, true);
      const action = '[data-slot="toast-action"]';
      await page.waitForSelector(action, { visible: true });
      assert.equal(await page.$eval(action, (button) => button.textContent), "Обновить");
      await page.locator(action).click();
      await page.waitForSelector('body[data-command="prepare_update:0.1.0-preview.6"]');
      const bar = '[data-slot="toast"] [role="progressbar"]';
      await page.waitForSelector(bar + "[data-indeterminate]", { visible: true });
      for (const received of [140, 80, 400]) {
        await page.evaluate((bytes) => {
          document.body.dataset.received = String(bytes);
        }, received);
        await page.waitForSelector(`${bar}[aria-valuenow="${received / 4}"]`, { visible: true });
        const notice = await page.$eval('[data-slot="toast"]', (el) => el.textContent);
        assert.ok(notice?.includes(`${received} из 400 МиБ`));
        assert.ok(notice.includes(received === 400 ? "Проверяем файлы" : "Скачиваем обновление"));
        if (received === 140) {
          await page.locator('button[aria-label="Настройки"]').click();
          await page.waitForSelector(
            '[aria-labelledby="desktop-update-title"] [aria-valuenow="35"]',
            { visible: true },
          );
          await page.waitForSelector(bar, { hidden: true });
          await page.locator('[aria-label="Закрыть настройки"]').click();
          await page.waitForSelector(bar, { visible: true });
        }
      }
      await page.evaluate(() => window.dispatchEvent(new Event("download-complete")));
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent === "Установить и перезапустить",
        {},
        action,
      );
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "prepare_update:0.1.0-preview.6",
      );
      assert.ok(await page.$('[data-slot="toast"][data-agent-confirm]'));
      await page.locator(action).click();
      await page.waitForSelector('body[data-command="install_update:0.1.0-preview.6"]');
      assert.equal(new URL(page.url()).origin, origin);
    },
    {
      freshFolder: folder,
      desktopUpdate: { installedVersion: currentVersion, respond: () => Response.json(available) },
    },
  );

  let attempts = 0;
  await check(
    "Desktop settings can retry when the startup request returns HTTP 503",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const section = 'section[aria-labelledby="desktop-update-title"]';
      const hasStatus = (message: string) =>
        page.waitForFunction(
          (selector, text) => document.querySelector(selector)?.textContent === text,
          {},
          `${section} [role="status"]`,
          message,
        );
      await hasStatus("Не удалось проверить обновления. Попробуйте ещё раз.");
      assert.match(
        await page.$eval(section, (element) => element.textContent ?? ""),
        /0\.1\.0-preview\.5/,
      );
      assert.equal(attempts, 1);
      await page.locator(`${section} button`).click();
      await hasStatus("Доступна версия 0.1.0-preview.6.");
      assert.equal(attempts, 2);
      assert.equal(
        await page.$eval(`${section} > button`, (button) => button.textContent),
        "Обновить",
      );
      assert.equal(await page.$('[data-slot="toast"]'), null);
    },
    {
      freshFolder: folder,
      desktopUpdate: {
        installedVersion: currentVersion,
        respond: () =>
          ++attempts === 1 ? new Response(null, { status: 503 }) : Response.json(available),
      },
    },
  );
}
