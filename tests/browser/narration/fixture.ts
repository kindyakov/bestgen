import type { Page } from "puppeteer-core";
export type NarrationPage = ReturnType<typeof narrationPage>;
export function narrationPage(page: Page, content: string) {
  const act = (label: string, value?: string) =>
    page.evaluate((name, v) => Reflect.get(window, "actOnNarration")(name, v), label, value);
  async function open(attributes: string) {
    await page.goto("about:blank");

    await page.setContent(
      '<base href="http://127.0.0.1/"><body ' + attributes + '><div id="app"></div></body>',
    );
    await page.addScriptTag({ content, type: "module" });
  }

  const approve = (accepted = true) =>
    page.evaluate((allowed) => {
      if (allowed) document.body.dataset.approved = "yes";
      else delete document.body.dataset.approved;
    }, accepted);
  return { page, open, act, approve };
}
