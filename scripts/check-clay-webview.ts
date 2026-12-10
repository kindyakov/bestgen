import assert from "node:assert/strict";
import type { Frame, Page } from "puppeteer-core";
import { clayCuts, retimeClay } from "../tests/fixtures/clay-cut";

const colors = ["rgb(255, 0, 254)", "rgb(0, 255, 1)"] as const;
export const quarterFrameCut = clayCuts[1];

export function clayWithVisibleMarkers(html: string) {
  return retimeClay(html, quarterFrameCut.cut).replace(
    /<div\b[^>]*\bid="scene-0([12])"[^>]*>/g,
    (tag, scene: string) =>
      tag +
      `<span data-clay-marker style="position:absolute;top:20%;left:20%;width:96px;height:96px;z-index:100;background:${colors[Number(scene) - 1]}"></span>`,
  );
}

export async function checkVisibleCut(page: Page, frame: Frame, ffmpeg: string) {
  const player = await page.waitForSelector("hyperframes-player");
  assert.ok(player);
  const first = quarterFrameCut.firstIncoming;
  for (const index of [first - 2, first - 1, first, first + 1, first - 1, first]) {
    const time = index / 24;
    await player.evaluate(
      (element, time) => Reflect.get(element, "seek").call(element, time),
      time,
    );
    await frame.waitForFunction(
      (time) => Math.abs(Reflect.get(window, "__timelines").main.time() - time) < 0.0001,
      { timeout: 5000, polling: 50 },
      time,
    );
    const scene = index < first ? "#scene-01" : "#scene-02";
    assert.ok(
      await frame.$eval(scene + " canvas", (canvas) =>
        canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      ),
      `Canvas of ${scene} is hidden at frame ${index}`,
    );
    const marker = await frame.$(scene + " span[data-clay-marker]");
    assert.ok(marker, "Clay scene marker missing");
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    // Sample the top-level compositor screenshot. Element bounds from an
    // out-of-process iframe can be reported in a different coordinate space.
    const png = await page.screenshot();
    const decoded = Bun.spawnSync(
      [ffmpeg, "-v", "error", "-i", "pipe:0", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
      { stdin: png, windowsHide: true },
    );
    assert.equal(decoded.exitCode, 0, decoded.stderr.toString());
    let magenta = 0;
    let green = 0;
    for (let offset = 0; offset < decoded.stdout.length; offset += 3) {
      const [r, g, b] = [
        decoded.stdout[offset]!,
        decoded.stdout[offset + 1]!,
        decoded.stdout[offset + 2]!,
      ];
      if (r >= 253 && g <= 2 && b >= 252) magenta++;
      if (r <= 2 && g >= 253 && b <= 3) green++;
    }
    assert.ok(
      index < first ? magenta > 32 && green < 8 : green > 32 && magenta < 8,
      `Wrong visible scene in WebView2 at frame ${index}: ${magenta} magenta and ${green} green pixels`,
    );
  }
  process.stdout.write(
    `WebView2 visible cut at ${quarterFrameCut.cut}s: 168–169 outgoing, 170–171 incoming, backward seek passed\n`,
  );
}

export async function measureClayPlayback(page: Page) {
  const play = await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Воспроизвести"]'),
  );
  const button = play.asElement();
  assert.ok(button);
  const measurement = page.evaluate(async () => {
    const player = document.querySelector("hyperframes-player")!;
    const readTime = () => Number(Reflect.get(player, "currentTime"));
    const start = performance.now();
    let tick = start;
    let lastProgress = start;
    let previous = readTime();
    let maxUiGap = 0;
    let maxProgressGap = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      maxUiGap = Math.max(maxUiGap, now - tick);
      tick = now;
      const time = readTime();
      if (time > previous + 0.001) {
        maxProgressGap = Math.max(maxProgressGap, now - lastProgress);
        lastProgress = now;
        previous = time;
      }
    }, 100);
    try {
      while (readTime() < 52 - 1 / 24 && performance.now() - start < 62000)
        await new Promise((resolve) => setTimeout(resolve, 100));
      return {
        elapsedMs: Math.round(performance.now() - start),
        maxUiGap: Math.round(maxUiGap),
        maxProgressGap: Math.round(maxProgressGap),
        reached: readTime(),
      };
    } finally {
      clearInterval(timer);
    }
  });
  const [result] = await Promise.all([measurement, (await button.toElement("button")).click()]);
  assert.ok(
    result.reached >= 52 - 1 / 24 &&
      result.elapsedMs < 57000 &&
      result.maxUiGap < 1500 &&
      result.maxProgressGap < 2000,
    "Clay playback did not stay responsive: " + JSON.stringify(result),
  );
  process.stdout.write("WebView2 Clay playback " + JSON.stringify(result) + "\n");
  return result;
}
