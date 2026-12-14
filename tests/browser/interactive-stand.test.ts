import { expect, test } from "bun:test";
import puppeteer from "puppeteer-core";

test.skipIf(!process.env.BESTGEN_TEST_STUDIO_URL || !process.env.BESTGEN_TEST_BROWSER)(
  "card and button appearance keep explicit HEX colors readable across Studio themes",
  async () => {
    const browser = await puppeteer.launch({
      executablePath: process.env.BESTGEN_TEST_BROWSER,
      headless: true,
    });
    try {
      const page = await browser.newPage();
      await page.goto(process.env.BESTGEN_TEST_STUDIO_URL + "/dev/interactive", {
        waitUntil: "networkidle2",
      });
      await page.waitForSelector("[data-preview=Card] [data-surface-id]");
      const source = `<a2ui>
surface("appearance")
$/choice = ""
$/comment = ""
root = Card(color="#123456", padding="large", size="small", radius="none", child=Column(children=[
  Text(text="Проверка оформления", variant="heading"),
  RadioGroup(label="Варианты", options=[{label: "Один", value: "one"}, {label: "Два", value: "two"}], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", color="#FFEEDD", radius="large", size="large", final=false, action=Event("reply", {choice: $/choice, comment: $/comment}, userMessage="Продолжи."))
]))
</a2ui>`;
      await page.click("[data-editor-toggle]");
      await page.waitForSelector("#source");
      await page.waitForFunction(() => {
        const panel = document.querySelector('[data-slot="collapsible-panel"]');
        return panel && panel.clientHeight > 0 && !panel.getAnimations().length;
      });
      expect(
        await page.$eval(
          '[aria-label="Проверить описание"]',
          (button) => button.scrollWidth <= button.clientWidth + 1,
        ),
      ).toBe(true);
      await page.$eval(
        "#source",
        (input, value) => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            input,
            value,
          );
          input.dispatchEvent(new Event("input", { bubbles: true }));
        },
        source,
      );
      const compiled = page.waitForResponse(
        (response) =>
          response.url().endsWith("/dev/interactive/compile") &&
          response.request().postData()?.includes("appearance") === true,
        { timeout: 5000 },
      );
      await page.click('button[aria-label="Проверить описание"]');
      expect((await compiled).status()).toBe(200);
      const selector = '[data-surface-id="appearance"]';
      await page.waitForSelector(`${selector} [data-agent-confirm]`);
      for (const theme of ["dark", "light"]) {
        expect(
          await page.$eval("[data-stand-theme]", (main) => main.getAttribute("data-stand-theme")),
        ).toBe(theme);
        const colors = await page.$eval(selector, (surface) => {
          const heading = surface.querySelector("h3")!;
          const card = getComputedStyle(heading.closest<HTMLElement>('[style*="max-width"]')!);
          const button = getComputedStyle(surface.querySelector("[data-agent-confirm]")!);
          return {
            card: [card.backgroundColor, card.color, card.padding, card.borderRadius],
            heading: getComputedStyle(heading).color,
            button: [button.backgroundColor, button.color, button.borderRadius, button.fontSize],
          };
        });
        expect(colors).toEqual({
          card: ["rgb(18, 52, 86)", "rgb(255, 255, 255)", "20px", "0px"],
          heading: "rgb(255, 255, 255)",
          button: ["rgb(255, 238, 221)", "rgb(0, 0, 0)", "14px", "16px"],
        });
        if (theme === "dark") await page.click('button[aria-label="Светлая тема стенда"]');
      }
    } finally {
      await browser.close();
    }
  },
  45_000,
);
test.skipIf(!process.env.BESTGEN_TEST_STUDIO_URL || !process.env.BESTGEN_TEST_BROWSER)(
  "dev stand renders valid card and reports validation errors",
  async () => {
    const origin = process.env.BESTGEN_TEST_STUDIO_URL;
    const executablePath = process.env.BESTGEN_TEST_BROWSER;
    if (!origin || !executablePath)
      throw new Error("Set BESTGEN_TEST_STUDIO_URL and BESTGEN_TEST_BROWSER");
    const browser = await puppeteer.launch({ executablePath, headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(origin + "/dev/interactive", { waitUntil: "networkidle2" });
      await page.waitForSelector("[data-preview=Card] h3");
      await page.click("[data-component=Column]");
      await page.waitForSelector("[data-preview=Column] [data-surface-id] p");
      expect(
        await page.$$eval("[data-preview=Column] p", (nodes) => nodes.map((n) => n.textContent)),
      ).toEqual([
        "01   Подготовить сценарий",
        "02   Выбрать голос диктора",
        "03   Собрать видеоряд",
      ]);
      await page.click('[data-mode="compositions"]');
      await page.waitForSelector(
        '[aria-label="\u0418\u043d\u0442\u0435\u0440\u0430\u043a\u0442\u0438\u0432\u043d\u043e\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435"] [role="radio"]',
      );
      await page.click(
        '[aria-label="\u0418\u043d\u0442\u0435\u0440\u0430\u043a\u0442\u0438\u0432\u043d\u043e\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435"] [role="radio"]',
      );
      await page.type(
        '[aria-label="\u0418\u043d\u0442\u0435\u0440\u0430\u043a\u0442\u0438\u0432\u043d\u043e\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435"] textarea',
        "Demo comment",
      );
      await page.click('button[aria-label="Большой диалог"]');
      expect(
        await page.$eval(
          '[role="dialog"] textarea',
          (input) => (input as HTMLTextAreaElement).value,
        ),
      ).toBe("Demo comment");
      await page.click('[role="dialog"] > button');
      await page.click(
        '[aria-label="\u0418\u043d\u0442\u0435\u0440\u0430\u043a\u0442\u0438\u0432\u043d\u043e\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435"] button[data-slot="button"]',
      );
      await page.waitForFunction(() => document.body.textContent?.includes("Demo comment"));
      await page.click(
        'button[aria-label="\u0421\u0432\u0435\u0442\u043b\u0430\u044f \u0442\u0435\u043c\u0430 \u0441\u0442\u0435\u043d\u0434\u0430"]',
      );
      expect(
        await page.$eval("[data-stand-theme]", (el) => el.getAttribute("data-stand-theme")),
      ).toBe("light");
      await page.click("[data-mode=components]");
      await page.click('[data-component="HtmlPreview"]');
      await page.waitForSelector('[data-preview="HtmlPreview"] iframe[title="Атлас"]');
      expect(await page.$('[data-preview] [role="radio"]')).toBeNull();
      await page.focus("#prop-title");
      await page.keyboard.press("End");
      await page.keyboard.type(" 2");
      await page.waitForSelector('iframe[title="Атлас 2"]');
      await page.click('[data-mode="compositions"]');
      await page.click('button[data-stand-example="Сравнение трёх концепций"]');
      await page.waitForSelector('iframe[title="Атлас"][sandbox=""]', { timeout: 5000 });
      await page.waitForSelector('[role="combobox"][aria-label="Изображение"]', { timeout: 3000 });
      await page.waitForSelector('input[aria-label="Акцент, HEX"]', { timeout: 3000 });
      await page.waitForSelector('input[type="range"][aria-label="Сравнение титров"]', {
        timeout: 3000,
      });
      await page.click('button[data-stand-example="Прослушивание и выбор голоса"]');
      await page.waitForSelector('button[aria-label="Послушать Низкий тон"]');
      await page.click('button[aria-label="Послушать Низкий тон"]');
      await page.waitForFunction(() => {
        const audio = document.querySelector<HTMLAudioElement>('audio[aria-label="Низкий тон"]');
        return audio && !audio.paused && audio.currentTime > 0;
      });
      await page.waitForSelector(
        '[data-surface-id="demo_voices"] button[aria-label="Отправить голос"]',
      );
      await page.click('button[data-stand-example="Замечание к сцене"]');
      const storyboard = '[data-surface-id="storyboard"]';
      await page.waitForSelector(`${storyboard} [aria-valuenow="67"]`);
      await page.waitForFunction(
        (selector) =>
          (document.querySelector<HTMLVideoElement>(selector + " video")?.readyState ?? 0) >= 1,
        {},
        storyboard,
      );
      await page.click(`${storyboard} [aria-label="Открыть превью 1. Заставка"]`);
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes("Первый кадр"),
        {},
        storyboard,
      );
      await page.click("[data-editor-toggle]");
      await page.waitForSelector("#source");
      await page.waitForFunction(() => {
        const panel = document.querySelector('[data-slot="collapsible-panel"]');
        return panel && panel.clientHeight > 0 && !panel.getAnimations().length;
      });
      expect(
        await page.$eval(
          '[aria-label="Проверить описание"]',
          (button) => button.scrollWidth <= button.clientWidth + 1,
        ),
      ).toBe(true);
      const editor = await page.$(
        'textarea[aria-label="\u041e\u043f\u0438\u0441\u0430\u043d\u0438\u0435 A2UI"]',
      );
      if (!editor) throw new Error("Missing editor");
      await editor.focus();
      await page.keyboard.down("Control");
      await page.keyboard.press("a");
      await page.keyboard.up("Control");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("<a2ui>invalid</a2ui>");
      await page.click(
        'button[aria-label="\u041f\u0440\u043e\u0432\u0435\u0440\u0438\u0442\u044c \u043e\u043f\u0438\u0441\u0430\u043d\u0438\u0435"]',
      );
      await page.waitForSelector('[role="alert"]');
    } finally {
      await browser.close();
    }
  },
  30000,
);

test.skipIf(!process.env.BESTGEN_TEST_STUDIO_URL || !process.env.BESTGEN_TEST_BROWSER)(
  "dragging the comparison line updates the keyboard slider and the editor stays in the viewport",
  async () => {
    const browser = await puppeteer.launch({
      executablePath: process.env.BESTGEN_TEST_BROWSER,
      headless: true,
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1366, height: 800 });
      await page.goto(process.env.BESTGEN_TEST_STUDIO_URL + "/dev/interactive", {
        waitUntil: "networkidle2",
      });
      await page.click("[data-component=BeforeAfter]");
      const image = await page.waitForSelector("[data-preview=BeforeAfter] figure img");
      const box = await image?.boundingBox();
      if (!box) throw new Error("Missing comparison image");
      expect(
        await page.$$eval("[data-preview] img", (list) =>
          list.every(
            (img) =>
              getComputedStyle(img).pointerEvents === "none" &&
              getComputedStyle(img).userSelect === "none" &&
              !img.draggable,
          ),
        ),
      ).toBe(true);
      const y = box.y + box.height * 0.25;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.72, y, { steps: 8 });
      await page.mouse.up();
      const range = '[data-preview] input[type="range"][aria-label="Сравнение титров"]';
      await page.waitForFunction(
        (selector) => Number(document.querySelector<HTMLInputElement>(selector)?.value) > 70,
        {},
        range,
      );
      await page.focus(range);
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction(() => {
        const sliders = Array.from(
          document.querySelectorAll<HTMLInputElement>('[data-preview] input[type="range"]'),
        );
        return (
          sliders.length === 2 &&
          sliders[0]?.value === sliders[1]?.value &&
          Number(sliders[0]?.value) < 72
        );
      });
      await page.click("[data-editor-toggle]");
      await page.waitForSelector("#source");
      await page.setViewport({ width: 1200, height: 670 });
      await page.focus("#source");
      await page.keyboard.down("Control");
      await page.keyboard.press("End");
      await page.keyboard.up("Control");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(
        await page.$eval(
          "main",
          (el) => el.getBoundingClientRect().bottom === window.innerHeight && window.scrollY === 0,
        ),
      ).toBe(true);
    } finally {
      await browser.close();
    }
  },
  30000,
);
