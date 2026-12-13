import assert from "node:assert/strict";
import type { Page } from "puppeteer-core";

export async function ctrlClickProjectFile(page: Page, selector: string, suffix: string) {
  await page.evaluate(() => {
    const originalOpen = window.open;
    window.open = (url, target, features) => {
      window.open = originalOpen;
      document.documentElement.dataset.openedFileUrl = String(url);
      document.documentElement.dataset.openedFileTarget = target;
      document.documentElement.dataset.openedFileFeatures = features;
      return null;
    };
  });
  await page.keyboard.down("Control");
  try {
    await page.locator(selector).click();
  } finally {
    await page.keyboard.up("Control");
  }
  const { openedFileUrl, openedFileTarget, openedFileFeatures } = await page.evaluate(() => ({
    ...document.documentElement.dataset,
  }));
  assert.ok(openedFileUrl && openedFileUrl.startsWith("/api/bestgen/preview/"));
  assert.ok(openedFileUrl.endsWith(suffix), `Unexpected URL ${openedFileUrl}`);
  assert.equal(openedFileTarget, "_blank");
  assert.equal(openedFileFeatures, "noopener");
  const status = await page.evaluate(async (url) => (await fetch(url)).status, openedFileUrl);
  assert.equal(status, 200);
}
