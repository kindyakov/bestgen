import assert from "node:assert/strict";
import type { HTTPRequest } from "puppeteer-core";
import { holdRequest } from "../fixtures/requests";
import type { Studio } from "../fixtures/studio";
import { loader, preview, play } from "../fixtures/selectors";

export async function checkPreview({ check, origin }: Studio) {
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
