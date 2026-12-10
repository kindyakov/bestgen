import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer-core";
import { clayCuts, retimeClay } from "../tests/fixtures/clay-cut";
import { browserExecutable } from "./browser-executable";

const [folder, ...extra] = process.argv.slice(2);
if (!folder || folder.startsWith("-") || extra.length)
  throw new Error("Usage: bun scripts/check-clay-render.ts <Clay variant folder>");

const source = resolve(folder);
const original = await readFile(join(source, "index.html"), "utf8");
const origin = "http://127.0.0.1";
const prefix = "/api/bestgen/preview/clay/";
const browser = await puppeteer.launch({
  executablePath: await browserExecutable(),
  headless: true,
});

try {
  for (const fixture of clayCuts) {
    const { name, cut } = fixture;
    const golden = await readFile(
      new URL("../tests/fixtures/clay-24fps-" + name + ".png", import.meta.url),
    );
    const page = await browser.newPage();
    const html = retimeClay(original, cut).replace(
      /(data-composition-id="main"[^>]*data-fps=")(?:24|30)"/,
      (_, start) => start + '24"',
    );
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      if (url.protocol === "data:") return void (await request.continue());
      const name = url.pathname.slice(prefix.length);
      if (url.origin !== origin || !url.pathname.startsWith(prefix))
        return void (await request.abort());
      if (name === "index.html")
        return void (await request.respond({ contentType: "text/html", body: html }));
      if (
        !/^assets\/(?:visual\/(?:clay\/[\w-]+\.png|(?:gsap\.min|sea|captions)\.js)|concepts\/clay\.png)$/.test(
          name,
        )
      )
        return void (await request.abort());
      const body = await readFile(join(source, name));
      await request.respond({
        contentType: name.endsWith(".js") ? "application/javascript" : "image/png",
        body,
      });
    });
    await page.goto(origin + prefix + "index.html");
    const result = await page.evaluate(
      async ({ cut, firstIncoming }, reference) => {
        const root = document.querySelector<HTMLElement>("main")!;
        const scenes = [...root.querySelectorAll<HTMLElement>("[data-bestgen-scene]")];
        const timeline = Reflect.get(window, "__timelines").main;
        if (
          scenes.length !== 6 ||
          Number(root.dataset.fps) !== 24 ||
          Number(scenes[1]?.dataset.start) !== cut
        )
          throw new Error("Clay fixture timing did not match");
        await Promise.all(scenes.map((scene) => scene.querySelector("img")!.decode()));
        const canvases = scenes.map((scene) => scene.querySelector("canvas")!);
        const draws = canvases.map(() => ({ count: 0 }));
        for (const [i, canvas] of canvases.entries()) {
          const ctx = canvas.getContext("2d")!;
          const draw = ctx.drawImage.bind(ctx);
          const counter = draws[i]!;
          ctx.drawImage = (...args: unknown[]) => {
            counter.count++;
            Reflect.apply(draw, ctx, args);
          };
        }
        const seek = (t: number) => timeline.seek(t, false);
        const sample = document.createElement("canvas");
        const width = (sample.width = 48),
          height = (sample.height = 84);
        const ctx = sample.getContext("2d", { willReadFrequently: true })!;
        function pixels(scene: number) {
          // This isolated fixture selects a scene directly. The Windows test
          // checks clip visibility through the actual HyperFrames player.
          const element = scenes[scene]!;
          element.style.visibility = "visible";
          if (
            !canvases[scene]!.checkVisibility({ opacityProperty: true, visibilityProperty: true })
          )
            throw new Error("Clay canvas is hidden in scene " + scene);
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(canvases[scene]!, 0, 0, width, height);
          return ctx.getImageData(0, 0, width, height).data;
        }

        seek(0);
        const start = draws[0]!.count;
        for (let frame = 24; frame <= 114; frame++) seek(frame / 24);
        const holdDraws = draws[0]!.count - start;
        const times: [number, number][] = [
          [4 / 3, 0],
          [5.5, 0],
          [8, 1],
          [12, 1],
          [16, 2],
          [24, 2],
          [27, 3],
          [34, 3],
          [39, 4],
          [46, 4],
          [48, 5],
          [51.5, 5],
        ];
        // The incoming phase and its successor must also paint in reverse seek order.
        for (const n of [
          firstIncoming,
          firstIncoming + 1,
          firstIncoming - 1,
          firstIncoming,
          firstIncoming + 1,
        ]) {
          const scene = n < firstIncoming ? 0 : 1;
          seek(scene ? 12 : 2);
          const before = draws[scene]!.count;
          seek(n / 24);
          if (draws[scene]!.count <= before) throw new Error("Wrong Clay scene at frame " + n);
        }
        times.push([firstIncoming / 24, 1], [(firstIncoming + 1) / 24, 1]);
        const sheet = document.createElement("canvas");
        sheet.width = width * times.length;
        sheet.height = height;
        const sheetCtx = sheet.getContext("2d", { willReadFrequently: true })!;
        times.forEach(([t, scene], i) => {
          seek(t);
          pixels(scene);
          sheetCtx.drawImage(sample, i * width, 0);
        });
        seek(26 - 1 / 24);
        const plate = scenes[2]!.querySelector<HTMLElement>(".plate")!;
        const expectedOpacity = plate.style.opacity;
        seek(25.8);
        seek(25.9999999);
        const beforeCutOpacity = plate.style.opacity;
        seek(1247 / 24);
        const last = pixels(5);
        seek(45);
        seek(52);
        const terminal = pixels(5);
        const terminalMatches = last.every((value, i) => value === terminal[i]);
        const referenceImage = new Image();
        referenceImage.src = "data:image/png;base64," + reference;
        await referenceImage.decode();
        const actual = sheetCtx.getImageData(0, 0, sheet.width, height).data;
        if (referenceImage.width !== sheet.width || referenceImage.height !== height)
          throw new Error("Wrong Clay reference dimensions");
        sheetCtx.drawImage(referenceImage, 0, 0);
        const expected = sheetCtx.getImageData(0, 0, sheet.width, height).data;
        function error(a: number, b: number) {
          let total = 0;
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++)
              for (let c = 0; c < 3; c++)
                total += Math.abs(
                  actual[4 * (y * sheet.width + a * width + x) + c]! -
                    expected[4 * (y * sheet.width + b * width + x) + c]!,
                );
          return total / (width * height * 3);
        }
        const errors = times.map((_, i) => error(i, i));
        const first = times.length - 2,
          second = first + 1;
        return {
          holdDraws,
          terminalMatches,
          beforeCutOpacity,
          expectedOpacity,
          errors,
          incomingOrder:
            errors[first]! < error(first, second) && errors[second]! < error(second, first),
        };
      },
      fixture,
      golden.toString("base64"),
    );
    assert.equal(result.holdDraws, 360, "The held illustration should be painted once");
    assert.ok(result.terminalMatches, "Studio must hold the last exported frame");
    assert.ok(Number(result.expectedOpacity) > 0);
    assert.equal(result.beforeCutOpacity, result.expectedOpacity);
    assert.ok(
      result.errors.every((error) => error < 2),
      "Clay visual reference differs: " + result.errors.join(", "),
    );
    assert.ok(result.incomingOrder, "Wrong order of the first two incoming frames");
    process.stdout.write(
      `Clay 24 FPS passed at ${cut}s, max RGB error ${Math.max(...result.errors)}\n`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
