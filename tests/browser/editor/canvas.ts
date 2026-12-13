import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { api } from "../../../apps/server/src/api";
import { projectTemplateComposition } from "../../../apps/server/src/features/projects/project-templates";
import { holdRequest, type FixtureGates } from "../fixtures/requests";
import { previewPath, type Studio } from "../fixtures/studio";
import { loader, preview, play } from "../fixtures/selectors";

export async function checkCanvas({ check, origin, folder, browser }: Studio) {
  const sceneFolder = await mkdtemp(join(folder, "scene-"));
  const sceneFile = join(sceneFolder, "index.html");
  const sceneHtml = projectTemplateComposition("title", "16:9");
  try {
    const canvasScene = (version: number) =>
      sceneHtml.replace(
        "</main>",
        `<canvas data-bestgen-video-preview width="80" height="80" style="position:absolute;z-index:2"></canvas>
      <script>
        const ctx = document.querySelector("canvas").getContext("2d");
        function draw(time) {
          ctx.fillStyle = "rgb(" + Math.floor(time*20) + ",${version},0)";
          ctx.fillRect(0,0,80,80);
        }
        draw(0);
        let delayed=false;
        window.addEventListener("hf-seek", ({detail}) => {
          if (delayed || ![2,3].includes(${version}) || !detail.time) return draw(detail.time);
          delayed=true;
          detail.waitUntil(new Promise(resolve => {
            setTimeout(() => { draw(detail.time); resolve(); }, 350);
          }));
        });
      </script></main>`,
      );
    await writeFile(sceneFile, canvasScene(1));
    const gates: FixtureGates = {
      open: Promise.resolve(),
      preview: Promise.resolve(),
      disconnectOnce: true,
    };
    await check(
      "HTML canvas refresh preserves playback, paused time and visible frame",
      async (page) => {
        await page.setUserAgent({ userAgent: (await browser.userAgent()) + " YaBrowser/99.0" });
        const requests: string[] = [];
        page.on("request", (request) => requests.push(request.url()));
        const reconnected = page.waitForResponse(
          (response) => response.url().endsWith("/watch") && response.status() === 200,
        );
        const active = preview + " hyperframes-player:not([inert])";
        const pixel = () =>
          document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data;
        const currentFrame = () => {
          const frame = page.frames().find((frame) => frame.url().includes(previewPath));
          assert.ok(frame);
          return frame;
        };
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(play, { visible: true });
        const original = currentFrame();
        await reconnected;
        await page.click(play);
        await original.waitForFunction(
          () =>
            document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data[0]! >
            35,
        );
        let outgoingTime = 0;
        const replace = async (version: number) => {
          const old = await page.$(active);
          assert.ok(old);
          const held = holdRequest();
          gates.preview = held.wait;
          const ready = page.waitForResponse(
            (response) => response.url().endsWith("/player-ready") && response.status() === 204,
          );
          try {
            await writeFile(sceneFile, canvasScene(version));
            await page.waitForSelector(preview + " hyperframes-player[inert]");
            assert.ok(
              await old.evaluate(
                (el) =>
                  el.isConnected &&
                  !el.hasAttribute("inert") &&
                  getComputedStyle(el).opacity === "1",
              ),
            );
          } finally {
            held.release();
          }
          await ready;
          outgoingTime = await old.evaluate((el) => Reflect.get(el, "currentTime") as number);
          assert.ok(!(await old.evaluate((el) => el.isConnected)));
          const frame = currentFrame();
          await frame.waitForFunction(
            (id) =>
              document.querySelector("canvas")?.getContext("2d")?.getImageData(0, 0, 1, 1)
                .data[1] === id,
            {},
            version,
          );
          return frame;
        };
        const playing = await replace(2);
        const pause = preview + ' button[aria-label="Пауза"]';
        await page.waitForSelector(pause, { visible: true });
        const first = (await playing.evaluate(pixel))[0]!;
        assert.ok(
          outgoingTime > 1 && Math.abs(first / 20 - outgoingTime) < 0.45,
          `Playback jumped from ${outgoingTime} to ${first / 20}`,
        );
        await playing.waitForFunction(
          (value) =>
            document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data[0]! >
            value + 2,
          {},
          first,
        );
        await page.click(pause);
        await page.waitForSelector(play, { visible: true });
        const before = (await playing.evaluate(pixel))[0]!;
        const paused = await replace(3);
        await page.waitForSelector(play, { visible: true });
        const after = (await paused.evaluate(pixel))[0]!;
        assert.ok(Math.abs(before - after) <= 3, `Paused position changed: ${before} to ${after}`);
        const held = holdRequest();
        const snapshot = Promise.withResolvers<string>();
        gates.afterRefresh = async (project) => {
          snapshot.resolve(project.previewUrl);
          await held.wait;
        };
        const finalReady = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        let stalePath: string;
        try {
          await writeFile(sceneFile, canvasScene(4));
          stalePath = await Promise.race([
            snapshot.promise,
            Bun.sleep(10000).then(() => {
              throw Error("Missing file event");
            }),
          ]);
          await writeFile(sceneFile, canvasScene(5));
          delete gates.afterRefresh;
          const manual = page.waitForRequest((request) => request.url().endsWith("/projects/open"));
          await page.click(preview + ' button[aria-label="Обновить превью"]');
          assert.equal(
            JSON.parse((await (await manual).fetchPostData()) ?? "{}").refreshOnly,
            true,
          );
        } finally {
          delete gates.afterRefresh;
          held.release();
        }
        await page.waitForFunction(
          (selector) => !document.querySelector(selector),
          {},
          preview + ' button[aria-label="Обновить превью"]:disabled',
        );
        await finalReady;
        assert.equal((await currentFrame().evaluate(pixel))[1], 5);
        assert.ok(
          !requests.some((url) => new URL(url).pathname === stalePath),
          "Loaded stale revision",
        );

        assert.ok(
          !requests.some(
            (url) => url.includes(".bestgen-preview.webm") || url.includes("bestgen-preview-frame"),
          ),
        );
      },
      { gates, freshFolder: sceneFolder, restoreFolder: true },
    );
    await writeFile(sceneFile, sceneHtml);
    await check(
      "Text double-click edits the frame and a timeline scene scopes the chat request",
      async (page) => {
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(play, { visible: true });
        await page.waitForSelector(loader, { hidden: true });
        const frame = page.frames().find((frame) => frame.url().includes("/preview/"));
        assert.ok(frame);
        async function doubleClickHeading() {
          const heading = await page
            .frames()
            .find((item) => item.url().includes(previewPath))
            ?.waitForSelector("#scene-1 h1", { visible: true });
          assert.ok(heading);
          const point = await heading!.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const line = range.getClientRects()[0];
            if (!line) throw new Error("The heading has no rendered text");
            return {
              x: (line.left + line.width / 2) / window.innerWidth,
              y: (line.top + line.height / 2) / window.innerHeight,
            };
          });
          const rect = await page.$eval(`${preview} hyperframes-player`, (element) =>
            (element as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement
              .getBoundingClientRect()
              .toJSON(),
          );
          await page.mouse.click(
            rect.left + rect.width * point.x,
            rect.top + rect.height * point.y,
            {
              count: 2,
            },
          );
        }
        const editor = '[aria-label="Правка текста в кадре"]';
        const text = `${editor} textarea`;
        await doubleClickHeading();
        await page.waitForSelector(text, { visible: true });
        assert.equal(await page.$eval(text, (element) => element === document.activeElement), true);
        await page.locator(text).fill("Отменённая правка");
        await writeFile(join(sceneFolder, "note.txt"), "change");
        await page.waitForSelector(editor + ' [role="alert"]');
        assert.equal(
          await page.$eval(text, (el) => (el as HTMLTextAreaElement).value),
          "Отменённая правка",
        );
        assert.ok(await page.$(editor + ' button[type="submit"]:disabled'));
        const swapped = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(editor, { hidden: true });
        assert.equal(await readFile(sceneFile, "utf8"), sceneHtml);
        await swapped;
        await doubleClickHeading();
        await page.locator(text).fill("Новый заголовок");
        const saved = page.waitForResponse(
          (response) => response.url().endsWith("/canvas") && response.ok(),
        );
        await page.keyboard.down("Control");
        await page.keyboard.press("Enter");
        await page.keyboard.up("Control");
        const updated = (await (await saved).json()) as { projectId: string; revision: string };
        await page.waitForSelector(editor, { hidden: true });
        const html = await readFile(sceneFile, "utf8");
        assert.ok(html.includes(">Новый заголовок</h1>"));
        assert.ok(html.includes(">В центре внимания</h1>"));

        const editScene = 'button[aria-label="Править эту сцену"]';
        const clip = '[aria-label="Таймлайн"] [data-clip-start="0"]';
        const chatInput = '[data-slot="composer"] [contenteditable="true"]';
        await page.locator(clip).click();
        await page.locator(editScene).click();
        await page.waitForFunction(
          (selector) => document.querySelector(selector) === document.activeElement,
          {},
          chatInput,
        );
        const clear = 'button[aria-label="Убрать выбранную сцену"]';
        await page.waitForSelector(clear, { visible: true });
        await page.keyboard.type("Замени заголовок");
        await page.locator(clear).click();
        await page.waitForSelector(clear, { hidden: true });
        assert.equal(
          await page.$eval(chatInput, (element) => element.textContent),
          "Замени заголовок",
        );
        await page.locator(editScene).click();
        const sending = page.waitForRequest((request) =>
          new URL(request.url()).pathname.endsWith("/chat/codex/send"),
        );
        await page.keyboard.press("Enter");
        const request = await sending;
        const body = JSON.parse((await request.fetchPostData()) ?? "{}");
        const timeline = await (
          await api.request(`/projects/${updated.projectId}/timeline/${updated.revision}`)
        ).json();
        const expected = timeline.elements.find(
          (item: { startTime: number }) => item.startTime === 0,
        );
        assert.ok(expected);
        assert.deepEqual(body.scene, { id: expected.id, revision: updated.revision });
        assert.equal(body.operation, "edit");
        assert.equal(body.text, "Замени заголовок");
        await page.waitForSelector(clear, { hidden: true });
      },
      { freshFolder: sceneFolder, restoreFolder: true },
    );
  } finally {
    await rm(sceneFolder, { recursive: true, force: true });
  }
}
