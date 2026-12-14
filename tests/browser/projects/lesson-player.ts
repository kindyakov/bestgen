import assert from "node:assert/strict";
import type { Page } from "puppeteer-core";
import { projectTemplatePreview } from "../../../apps/server/src/features/projects/project-templates";

export async function checkLessonPlayback(page: Page) {
  for (const format of ["16:9", "9:16"] as const) {
    const html = projectTemplatePreview("lesson-player", format)
      .replace(
        /(<section id="slide-2"[^>]*>)/,
        '$1<div class="clip" data-start="3" data-duration="3" data-track-index="2"><input id="answer" data-answer="4" style="width:92px;height:40px;margin:32px"></div>',
      )
      .replace(
        "</main>",
        `<div hidden data-lesson-action="chat" data-start="oops"></div>
      <div hidden data-lesson-action="speaker" data-start="1" data-value="male"></div>
      <div hidden data-mascot-state="speaking" data-start="0.4" data-duration="0.4"></div>
      <div hidden data-lesson-action="chat" data-start="1.2"></div>
      <div hidden data-lesson-action="voice" data-start="1.6"></div>
      <div hidden data-lesson-action="close" data-start="1.95"></div>
      <div hidden data-lesson-action="pause" data-start="2"></div>
      <div hidden data-lesson-action="resume" data-start="4"></div>
      <div hidden data-lesson-caption="Первый шаг" data-start="1" data-duration="2"></div>
      <div hidden data-lesson-action="input" data-start="5.1" data-target="#answer" data-value="4"></div>
      <div hidden data-lesson-action="check" data-start="5.2"></div></main>`,
      );
    await page.goto("about:blank");
    await page.setViewport(
      format === "16:9" ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 },
    );
    await page.setContent(html);
    await page.waitForFunction(() => Reflect.get(window, "__player")?.seek);
    const seek = (at: number) =>
      page.evaluate(async (t) => {
        Reflect.get(window, "__player").seek(t);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return [
          Reflect.get(window, "bestgenLesson").getTime(),
          document.querySelector("[data-lesson-count]")?.textContent,
          document.querySelector("[data-caption-text]")?.textContent,
          document.querySelector(".lp-toast")?.textContent,
        ];
      }, at);
    const progress = () =>
      page.$eval("[role=progressbar]", (el) =>
        Math.round((100 * parseFloat(getComputedStyle(el, "::before").width)) / el.clientWidth),
      );
    const rigAt = async (time: number) => {
      await seek(time);
      return page.$eval(".bm[data-active=true]", (el) => el.getAttribute("data-rig"));
    };
    assert.equal(await rigAt(0.48), "point");
    assert.equal(await rigAt(0.56), "talk");
    assert.equal(await rigAt(0.88), "talk");
    assert.equal(await rigAt(0.98), "point");
    assert.equal(await rigAt(0.48), "point");
    await seek(5.5);
    if (format === "16:9") assert.equal(await progress(), 100);
    await seek(1.3);
    if (format === "16:9") assert.equal(await progress(), 50);
    const opacity = () =>
      page.$eval("[data-lesson-chat]", (el) => Number(getComputedStyle(el).opacity));
    const halfway = await opacity();
    assert.ok(halfway > 0 && halfway < 1);
    await seek(1.55);
    assert.equal(await opacity(), 1);
    await seek(1.3);
    assert.equal(await opacity(), halfway);
    await seek(1.7);
    assert.ok((await opacity()) < 1 && (await opacity()) > 0);
    assert.deepEqual(await seek(3.8), [2, "1/2", "Первый шаг", ""]);
    const skin = () => page.$eval(".bm[data-active=true]", (el) => el.getAttribute("data-skin"));
    assert.equal(await skin(), "blue");
    assert.deepEqual(await seek(5.5), [3.5, "2/2", "", "Верно!"]);
    await page.evaluate(() =>
      document.querySelector("#slide-2")!.addEventListener("lesson-reset", () => {
        document.querySelector<HTMLInputElement>("#answer")!.value = "7";
      }),
    );
    await seek(0.25);
    assert.equal(await skin(), "pink");
    if (format === "16:9") {
      await page.click("aside [data-control=chat][aria-pressed=false]");
      await page.waitForFunction(() => document.activeElement?.matches(".lp-chat input"));
      await page.waitForFunction(
        () => document.querySelector<HTMLElement>(".lp-chat")?.style.opacity === "1",
      );
      await page.click("aside [data-control=voice]");
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".lp-chat")?.hidden);
      await page.evaluate(() => Reflect.get(window, "bestgenLesson").clear());
    }
    if (format === "9:16") await page.click("[data-control=tutor]");
    for (const [color, label] of [
      ["blue", "Мужской"],
      ["pink", "Женский"],
    ]) {
      await page.click("[data-control=speaker]");
      assert.equal(await skin(), color);
      assert.equal(
        await page.$eval("[data-control=speaker]", (el) => el.textContent?.trim()),
        label,
      );
    }
    await page.evaluate(() => Reflect.get(window, "bestgenLesson").clear());
    await page.click("[data-control=pause]");
    await new Promise((resolve) => setTimeout(resolve, 150));
    await page.click("[data-control=resume]");
    const recorded = await page.evaluate(() => {
      const dom = new DOMParser().parseFromString(
        Reflect.get(window, "bestgenLesson").recording(),
        "text/html",
      );
      return [...dom.querySelectorAll("[data-start]")].map((el) =>
        Number(el.getAttribute("data-start")),
      );
    });
    assert.ok(recorded[1]! - recorded[0]! >= 0.1);
    await page.evaluate(() => Reflect.get(window, "bestgenLesson").clear());
    await page.evaluate(() => Reflect.get(window, "bestgenLesson").perform("next"));
    assert.equal(await page.$eval("#answer", (e) => (e as HTMLInputElement).value), "7");
    await page.click("#answer");
    await page.keyboard.type("9");
    assert.match(
      await page.evaluate(() => Reflect.get(window, "bestgenLesson").recording()),
      /data-lesson-action="input"/,
    );
    await page.evaluate(() => Reflect.get(window, "bestgenLesson").clear());
    assert.deepEqual(await seek(3.8), [2, "1/2", "Первый шаг", ""]);
  }
}
