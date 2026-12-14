import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import type { Browser } from "puppeteer-core";

type AgentEntry = {
  ref: string;
  component: string;
  label?: string;
  offPage?: boolean;
  open?: boolean;
  buttons?: string[];
};

type FixtureWindow = Window & {
  chatWidthAgent?: {
    snapshot(): AgentEntry[];
    act(input: {
      steps: { ref: string; action: string; args: (string | boolean)[] }[];
    }): Promise<{ ok: boolean; error?: { message?: string } }>;
  };
};

const studioPath = (path: string) =>
  fileURLToPath(new URL(`../../../apps/studio/${path}`, import.meta.url));

export async function checkChatWidthAgent(browser: Browser) {
  const { outputs } = await Bun.build({
    entrypoints: [studioPath("test/chat-width-agent.fixture.tsx")],
    target: "browser",
    tsconfig: studioPath("tsconfig.json"),
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  const bundle = await outputs[0]!.text();
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.isNavigationRequest()) {
        return request.respond({ contentType: "text/html", body: "<!doctype html><body></body>" });
      }
      return request.abort();
    });
    await page.goto("http://chat-width.test");
    await page.addScriptTag({ content: bundle, type: "module" });
    await page.waitForSelector('button[aria-label="Ширина чата"]');

    const snapshot = () =>
      page.evaluate(() => (window as FixtureWindow).chatWidthAgent!.snapshot());
    const components = (await snapshot()).filter(
      (entry) => !entry.offPage && entry.component !== "more",
    );
    for (const entry of components) {
      assert.ok(entry.label, `${entry.component} ${entry.ref} has no name`);
    }
    const menu = components.find(
      (entry) => entry.component === "menu" && entry.label === "Ширина чата",
    );
    assert.ok(menu, "The agent cannot discover the chat width menu");
    assert.equal(menu.open, false);
    assert.equal(await page.$eval("output", (output) => output.textContent), "wide");

    const act = async (action: string, args: (string | boolean)[]) => {
      const result = await page.evaluate(
        (step) => (window as FixtureWindow).chatWidthAgent!.act({ steps: [step] }),
        { ref: menu.ref, action, args },
      );
      assert.ok(result.ok, result.error?.message);
    };
    for (const [label, value] of [
      ["Полная", "full"],
      ["Комфортная", "comfortable"],
      ["Широкая", "wide"],
    ]) {
      await act("setOpen", [true]);
      const openMenu: AgentEntry | undefined = (await snapshot()).find(
        (entry) => entry.ref === menu.ref,
      );
      assert.equal(openMenu?.open, true);
      const choices = openMenu?.buttons;
      assert.deepEqual(choices, ["Комфортная", "Широкая", "Полная"]);
      const choice = choices?.find((button) => button === label);
      assert.ok(choice);
      await act("press", [choice]);
      await page.waitForSelector('[role="menuitemradio"]', { hidden: true });
      assert.equal(await page.$eval("output", (output) => output.textContent), value);
    }
    process.stdout.write("PASS ui-sdk agent discovers and selects chat widths\n");
  } finally {
    await context.close();
  }
}
