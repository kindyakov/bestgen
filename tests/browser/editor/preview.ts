import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { HTTPRequest } from "puppeteer-core";
import { holdRequest } from "../fixtures/requests";
import type { Studio } from "../fixtures/studio";
import { loader, preview, play } from "../fixtures/selectors";
import { checkExportParity } from "./export-parity";

export async function checkPreview(studio: Studio) {
  const { check, origin, folder } = studio;
  if (process.env.BESTGEN_PREVIEW_CHECK)
    await checkExportParity(studio, process.env.BESTGEN_PREVIEW_CHECK);
  const nested = await mkdtemp(join(folder, "nested-"));
  const revision = await mkdtemp(join(folder, "revision-"));
  try {
    const save = (duration: number) =>
      writeFile(
        join(revision, "index.html"),
        `<!doctype html><html><head></head><body><main data-composition-id="main" data-start="0" data-duration="${duration}" data-width="640" data-height="360" data-no-timeline><div class="clip" data-start="0" data-duration="${duration}" data-track-index="0">Revision ${duration}</div></main></body></html>`,
      );
    await save(8);
    await check(
      "External change recovers after a failed replacement player",
      async (page) => {
        await page.goto(origin);
        await page.waitForSelector(play);
        await page.evaluate(() => {
          const player = document.querySelector("hyperframes-player")!;
          Reflect.get(player, "seek").call(player, 2);
          const observer = new MutationObserver(() => {
            const next = Array.from(document.querySelectorAll("hyperframes-player")).find(
              (p) => p !== player,
            );
            if (!next) return;
            observer.disconnect();
            next.dispatchEvent(new Event("error"));
            player.parentElement!.dataset.failureInjected = "yes";
          });
          observer.observe(player.parentElement!, { childList: true });
        });
        await save(12);
        await page.waitForFunction(() => {
          const players = document.querySelectorAll("[data-failure-injected] hyperframes-player");
          return (
            players.length === 1 &&
            Reflect.get(players[0]!, "duration") === 12 &&
            Math.abs(Reflect.get(players[0]!, "currentTime") - 2) < 0.1
          );
        });
        await page.waitForSelector(play);
      },
      { freshFolder: revision, restoreFolder: true },
    );
  } finally {
    await rm(revision, { recursive: true, force: true });
  }
  try {
    const hosts = [];
    for (let i = 0; i < 5; i++) {
      const id = "part-" + i;
      hosts.push(
        `<div class="clip" style="position:absolute;inset:0" data-composition-id="${id}" data-composition-src="${id}.html" data-start="${i * 2}" data-duration="2" data-track-index="0"></div>`,
      );
      await writeFile(
        join(nested, id + ".html"),
        `<div data-composition-id="${id}" data-duration="2" data-width="640" data-height="360"><p>${id}</p></div>`,
      );
    }
    await writeFile(
      join(nested, "index.html"),
      `<!doctype html><html><head></head><body><main data-composition-id="main" data-start="0" data-duration="10" data-width="640" data-height="360" data-no-timeline>${hosts.join("")}</main></body></html>`,
    );
    await check(
      "Native sceneParts suspends distant compositions and restores them on seek",
      async (page) => {
        await page.goto(origin);
        await page.waitForSelector(play);
        const frame = page.frames().find((f) => f.url().includes("/preview/"));
        assert.ok(frame);
        for (const t of [1, 9, 1]) {
          await page.$eval(
            "hyperframes-player",
            (el, time) => Reflect.get(el, "seek").call(el, time),
            t,
          );
          await frame.waitForFunction(
            (time) => {
              const hosts = document.querySelectorAll("main > [data-hf-scene]");
              const current = hosts[time === 1 ? 0 : 4];
              const far = hosts[time === 1 ? 4 : 0];
              return (
                current &&
                far &&
                !current.hasAttribute("data-hf-far-scene") &&
                far.hasAttribute("data-hf-far-scene") &&
                getComputedStyle(far).contentVisibility === "hidden"
              );
            },
            {},
            t,
          );
        }
      },
      { freshFolder: nested, restoreFolder: true },
    );
  } finally {
    await rm(nested, { recursive: true, force: true });
  }
  const dense = await mkdtemp(join(folder, "dense-"));
  try {
    const scene = (
      start: number,
    ) => `<div class="clip" data-bestgen-scene="Scene ${start}" id="scene-${start}" data-start="${start}" data-duration="5" data-track-index="0">
      <svg>${'<circle cx="10" cy="10" r="5"/>'.repeat(start === 0 ? 63 : 64)}</svg></div>`;
    await writeFile(
      join(dense, "index.html"),
      `<!doctype html><html><head><style>
      .clip,svg{position:absolute;inset:0}circle{animation:fade 2s linear infinite}circle:nth-child(even){animation:fade 3s .25s linear infinite}
      @keyframes fade{from{opacity:0}to{opacity:1}}</style></head><body>
      <main data-composition-id="main" data-start="0" data-duration="10" data-width="640" data-height="360" data-no-timeline>
      ${scene(0)}${scene(5)}</main></body></html>`,
    );
    await check(
      "Dense SVG scenes pause and seek without accumulating animations",
      async (page) => {
        await page.goto(origin);
        await page.waitForSelector(play);
        const frame = page.frames().find((f) => f.url().includes("/preview/"));
        assert.ok(frame);
        await page.click(play);
        await frame.waitForFunction(
          () =>
            document.getAnimations().length === 63 &&
            Number(document.getAnimations()[0]?.currentTime) > 200,
        );
        await page.click(play.replace("Воспроизвести", "Пауза"));
        await page.waitForSelector(play);
        const stopped = await frame.evaluate(async () => {
          const time = () => Number(document.getAnimations()[0]?.currentTime);
          await new Promise((resolve) => setTimeout(resolve, 150));
          const before = time();
          await new Promise((resolve) => setTimeout(resolve, 250));
          return time() === before;
        });
        assert.ok(stopped, "The preview clock kept running after pause");
        const bar = await page.$eval('[aria-label="Перемотка"]', (thumb) => {
          const bounds = thumb.closest('[class*="flex-1"]')!.getBoundingClientRect();
          return { x: bounds.x, y: bounds.y + bounds.height / 2, width: bounds.width };
        });
        for (const t of [6, 1, 6, 1]) {
          await page.mouse.click(bar.x + (bar.width * t) / 10, bar.y);
          await frame.waitForFunction(
            (time) => {
              const animations = document.getAnimations();
              const visible = document.querySelector(time >= 5 ? "#scene-5" : "#scene-0");
              return (
                animations.length === (time >= 5 ? 127 : 63) &&
                visible?.getAnimations({ subtree: true }).length === (time >= 5 ? 64 : 63) &&
                animations.every(
                  (a) =>
                    a.playState === "paused" && Math.abs(Number(a.currentTime) - time * 1000) < 110,
                )
              );
            },
            {},
            t,
          );
        }
        const ruler = await page.$eval('[data-clip="true"][data-clip-start="0"]', (clip) => {
          const rect = clip.getBoundingClientRect();
          const tick = Array.from(clip.closest("section")!.querySelectorAll("*")).find(
            (el) => el.childElementCount === 0 && el.textContent?.trim() === "00:00",
          );
          const bounds = tick?.getBoundingClientRect();
          return {
            x: rect.x,
            y: bounds ? bounds.y + bounds.height / 2 : rect.y - 20,
            width: rect.width * 2,
          };
        });
        for (const control of [bar, ruler]) {
          await page.mouse.click(control.x + control.width * 0.2, control.y);
          await frame.waitForFunction(
            () => Math.abs(Reflect.get(window, "__player").getTime() - 2) < 0.15,
            { timeout: 3000 },
          );
          await page.mouse.move(control.x + control.width * 0.2, control.y);
          await page.mouse.down();
          await page.mouse.move(control.x + control.width * 0.7, control.y, { steps: 10 });
          await page.mouse.up();
          await frame.waitForFunction(
            () => Math.abs(Reflect.get(window, "__player").getTime() - 7) < 0.15,
            { timeout: 3000 },
          );
          await page.waitForSelector(play);
        }
        for (const target of [6, 1, 6, 6]) {
          const phases: number[] = await frame.evaluate(async (time: number): Promise<number[]> => {
            Reflect.get(window, "__player").seek(time);
            await new Promise((resolve) => requestAnimationFrame(resolve));
            return document.getAnimations().map((a) => Number(a.currentTime));
          }, target);
          const opacity = await frame.evaluate(
            (t) =>
              Array.from(document.querySelectorAll(t >= 5 ? "#scene-5 circle" : "#scene-0 circle"))
                .slice(0, 2)
                .map((c) => Number(getComputedStyle(c).opacity)),
            target,
          );
          assert.ok(
            Math.abs(opacity[0]! - (target % 2) / 2) < 0.01 &&
              Math.abs(opacity[1]! - ((target - 0.25) % 3) / 3) < 0.01,
            JSON.stringify(opacity),
          );
          assert.equal(phases.length, target >= 5 ? 127 : 63);
          assert.ok(phases.every((ms) => Math.abs(ms - target * 1000) < 1));
        }
        await page.click(play);
        await page.waitForSelector(play.replace("Воспроизвести", "Пауза"));
        await page.mouse.click(bar.x + bar.width * 0.6, bar.y);
        await frame.waitForFunction(() => Number(document.getAnimations()[0]?.currentTime) > 6350, {
          timeout: 3000,
        });
        await page.click(play.replace("Воспроизвести", "Пауза"));
        await page.waitForSelector(play);
      },
      { freshFolder: dense, restoreFolder: true },
    );
  } finally {
    await rm(dense, { recursive: true, force: true });
  }
  await check("A busy preview frame leaves the studio responsive", async (page) => {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    const frame = page.frames().find((frame) => frame.url().includes("/api/bestgen/preview/"));
    assert.ok(frame);
    assert.notEqual(new URL(frame.url()).origin, origin);
    const probe = await page.evaluateHandle(() => {
      const ticks: number[] = [];
      const timer = window.setInterval(() => ticks.push(Date.now()), 50);
      return { ticks, timer };
    });
    const { startedAt, finishedAt } = await frame.evaluate(() => {
      const startedAt = Date.now();
      while (Date.now() - startedAt < 1200) {
        // Stand in for a composition drawing a slow synchronous canvas frame.
      }
      return { startedAt, finishedAt: Date.now() };
    });
    const ticks = await probe.evaluate(({ ticks, timer }) => {
      clearInterval(timer);
      return ticks;
    });
    await probe.dispose();
    assert.ok(
      ticks.some((tick) => tick > startedAt && tick < finishedAt),
      "Studio's event loop did not run while the preview was busy",
    );
  });

  const open = holdRequest();
  const waitingPreview = holdRequest();
  await check(
    "Saved project restores while a slow preview loads",
    async (page) => {
      try {
        const isProjectOpen = (request: HTTPRequest) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/bestgen/projects/open";
        await Promise.all([
          page.waitForRequest(isProjectOpen),
          page.goto(origin, { waitUntil: "domcontentloaded" }),
        ]);
        await page.waitForSelector(loader, { visible: true });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        assert.equal(
          await page.evaluate(() => document.body.innerText.includes("Выбрать папку")),
          false,
        );
        const restored = page.waitForResponse(
          (response) => isProjectOpen(response.request()) && response.ok(),
        );
        const previewRequested = page.waitForRequest((request) => {
          const path = new URL(request.url()).pathname;
          return (
            request.method() === "GET" &&
            path.startsWith("/api/bestgen/preview/") &&
            path.endsWith("/index.html")
          );
        });
        open.release();
        await Promise.all([restored, previewRequested]);
        await page.waitForSelector(loader, { hidden: true });
        await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
        assert.equal(
          await page.$(play),
          null,
          "Preview unexpectedly loaded before its response was released",
        );
        assert.equal(
          await page.$eval(preview, (panel) => Boolean(panel.closest("[inert]"))),
          false,
        );
        const reported = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        waitingPreview.release();
        await reported;
        await page.waitForSelector(play, { visible: true });
      } finally {
        open.release();
        waitingPreview.release();
      }
    },
    { gates: { open: open.wait, preview: waitingPreview.wait } },
  );
}
