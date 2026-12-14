import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { renderEnvironment } from "../../../packages/hyperframes/src/render";
import { play } from "../fixtures/selectors";
import type { Studio } from "../fixtures/studio";

// Match the original waveform, not the energy of the mixed soundtrack.
// Find one alignment for the clip and check each voiced half-second at it.
function checkAudio(
  mix: Buffer,
  source: Buffer,
  track: { id: string; start: number; duration: number },
) {
  const samples = Math.min(source.length / 2, Math.round(track.duration * 8000));
  const start = Math.round(track.start * 8000);
  const blocks: { i: number; end: number; power: number }[] = [];
  for (let i = 0; i < samples; i += 4000) {
    const end = Math.min(samples, i + 4000);
    let power = 0;
    for (let j = i; j < end; j++) power += source.readInt16LE(2 * j) ** 2;
    if (power > 4000 * 250 ** 2) blocks.push({ i, end, power });
  }
  assert.ok(blocks.length, track.id + " silent reference");
  function correlation(block: (typeof blocks)[number], offset: number) {
    let product = 0,
      power = 0;
    for (let j = block.i; j < block.end; j++) {
      const at = start + j + offset;
      const sample = at < 0 || at >= mix.length / 2 ? 0 : mix.readInt16LE(at * 2);
      product += sample * source.readInt16LE(j * 2);
      power += sample ** 2;
    }
    return product / Math.sqrt(block.power * Math.max(1, power));
  }
  const loudest = blocks.reduce((a, b) => (a.power > b.power ? a : b));
  let best = -1,
    lag = 0;
  for (let offset = -320; offset <= 320; offset++) {
    const score = correlation(loudest, offset);
    if (score > best) {
      best = score;
      lag = offset;
    }
  }
  for (const block of blocks) {
    const score = correlation(block, lag);
    assert.ok(
      score > 0.25,
      track.id + " mismatch at " + block.i / 8000 + "s correlation " + score + " lag " + lag,
    );
  }
}

function decode(ffmpeg: string, args: string[], input?: Uint8Array) {
  const result = Bun.spawnSync([ffmpeg, "-v", "error", ...args, "pipe:1"], {
    stdin: input ?? "ignore",
    windowsHide: true,
  });
  assert.equal(result.exitCode, 0, result.stderr.toString());
  assert.ok(result.stdout.length);
  return result.stdout;
}

export async function checkExportParity({ check, origin, folder }: Studio, root: string) {
  const env = await renderEnvironment();
  const ffmpeg = env.HYPERFRAMES_FFMPEG_PATH!;
  for (const [name, fps, seconds, frames] of [
    ["Echo", 30, 12, [15, 75, 105, 225, 285, 15]],
    ["Cat", 30, 30, [45, 95, 96, 204, 675, 45]],
    ["Clay", 24, 52, [48, 167, 168, 169, 170, 480, 1008, 48]],
  ] as const) {
    if (name === "Echo" && !existsSync(join(root, name))) continue;
    const project = await mkdtemp(join(folder, name));
    try {
      for (const file of ["index.html", "assets"])
        await cp(resolve(root, name, file), join(project, file), { recursive: true });
      const video = resolve(root, name + ".mp4");
      const probe = Bun.spawnSync(
        [
          env.HYPERFRAMES_FFPROBE_PATH!,
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-show_entries",
          "stream=nb_frames,avg_frame_rate",
          "-of",
          "json",
          video,
        ],
        { windowsHide: true },
      );
      assert.equal(probe.exitCode, 0, probe.stderr.toString());
      const info = JSON.parse(probe.stdout.toString()).streams[0];
      assert.equal(info.avg_frame_rate, fps + "/1");
      assert.equal(Number(info.nb_frames), fps * seconds);
      const audio = decode(ffmpeg, ["-i", video, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le"]);
      await check(
        name + " preview matches export",
        async (page) => {
          await page.goto(origin);
          await page.waitForSelector(play);
          const frame = page.frames().find((f) => f.url().includes("/preview/"));
          assert.ok(frame);
          const player = await page.$("hyperframes-player");
          assert.ok(player);
          const clock = () =>
            frame.evaluate(() => Number(Reflect.get(window, "__player").getTime()));
          await page.click(play);
          await frame.waitForFunction(() =>
            [...document.querySelectorAll("audio")].some(
              (a) => !a.paused && !a.muted && a.volume > 0 && a.currentTime > 0.15,
            ),
          );
          const start = Date.now();
          await page.click(play.replace("Воспроизвести", "Пауза"));
          await frame.waitForFunction(() =>
            [...document.querySelectorAll("audio")].every((a) => a.paused),
          );
          await page.waitForFunction(
            () =>
              Array.from(document.querySelectorAll("audio")).every((a) => a.paused) &&
              Array.from(
                document
                  .querySelector("hyperframes-player")
                  ?.shadowRoot?.querySelectorAll("audio") ?? [],
              ).every((a) => a.paused),
          );
          const time = await clock();
          const latency = Date.now() - start;
          await Bun.sleep(350);
          assert.ok(
            Math.abs((await clock()) - time) < 0.04 && latency < 1000,
            name + " pause " + latency + "ms",
          );
          const tracks = await frame.evaluate(() =>
            Array.from(
              document.querySelectorAll<HTMLAudioElement>("audio[data-start][data-duration]"),
              (a) => ({
                id: a.id,
                start: Number(a.dataset.start),
                duration: Number(a.dataset.duration),
              }),
            ),
          );
          assert.equal(tracks.length, name === "Echo" ? 1 : name === "Cat" ? 9 : 14);
          const sources = await Bun.file(join(project, "index.html")).text();
          const voices = tracks.filter((t) => name === "Echo" || t.id.startsWith("voice-"));
          assert.equal(voices.length, name === "Echo" ? 1 : name === "Cat" ? 9 : 6);
          for (const track of voices) {
            const tag = Array.from(sources.matchAll(/<audio\b[^>]*>/gi), (m) => m[0]).find((tag) =>
              tag.includes('id="' + track.id + '"'),
            );
            const src = tag?.match(/\bsrc="([^"]+)"/)?.[1];
            assert.ok(src && /^(?:\.\/)?assets\//.test(src) && !src.includes(".."));
            const reference = decode(ffmpeg, [
              "-i",
              join(project, src),
              "-vn",
              "-ac",
              "1",
              "-ar",
              "8000",
              "-f",
              "s16le",
            ]);
            checkAudio(audio, reference, track);
          }
          await player.evaluate((el) => Reflect.get(el, "seek").call(el, 0));
          await frame.waitForFunction(() => Reflect.get(window, "__player").getTime() < 0.01);
          const clip = await player.boundingBox();
          assert.ok(clip);
          const started = Date.now();
          await page.click(play);
          const progress = page.evaluate(async (duration) => {
            const element = document.querySelector("hyperframes-player")!;
            const now = () => Number(Reflect.get(element, "currentTime"));
            const start = performance.now();
            let last = start;
            let position = 0;
            const intervals: number[] = [];
            while (
              position < duration - 0.05 &&
              performance.now() - start < (duration + 5) * 1000
            ) {
              await new Promise((resolve) => setTimeout(resolve, 50));
              if (now() <= position) continue;
              position = now();
              intervals.push(performance.now() - last);
              last = performance.now();
            }
            intervals.sort((a, b) => a - b);
            return {
              position,
              max: Math.round(intervals.at(-1) ?? 0),
              p95: Math.round(intervals[Math.floor(intervals.length * 0.95)] ?? 0),
            };
          }, seconds);
          // Inspect the painted player independently of timeupdate. These three
          // fixtures all have motion or a cut within each four-second window.
          const watchPaint = async () => {
            const captures: Buffer[] = [];
            for (let second = 1; second < seconds; second += 2) {
              await frame.waitForFunction(
                (target) => Reflect.get(window, "__player").getTime() >= target,
                { timeout: 5000 },
                second,
              );
              const before = await clock();
              const image = Buffer.from(
                await page.screenshot({ clip, captureBeyondViewport: false }),
              );
              const after = await clock();
              assert.ok(
                before >= second - 0.05 && after < second + 1.5,
                name + " late screenshot at " + second + " (" + before + " to " + after + ")",
              );
              captures.push(image);
            }
            return captures;
          };
          const [gaps, captures] = await Promise.all([progress, watchPaint()]);
          const elapsed = Date.now() - started;
          const pixels = decode(
            ffmpeg,
            [
              "-f",
              "image2pipe",
              "-i",
              "pipe:0",
              "-vf",
              "scale=90:160:flags=area",
              "-pix_fmt",
              "gray",
              "-f",
              "rawvideo",
            ],
            Buffer.concat(captures),
          );
          const size = 90 * 160;
          assert.equal(pixels.length, captures.length * size);
          let unchanged = 0;
          for (let i = 0; i < captures.length; i++) {
            const current = pixels.subarray(i * size, (i + 1) * size);
            assert.ok(
              current.some((v) => v > 60),
              name + " blank frame at " + (2 * i + 1),
            );
            unchanged =
              i && current.equals(pixels.subarray((i - 1) * size, i * size)) ? unchanged + 1 : 0;
            assert.ok(unchanged < 2, name + " frozen image at " + (2 * i + 1));
          }
          const missed = await frame.evaluate(() =>
            [...document.querySelectorAll("audio")]
              .filter(
                (a) =>
                  a.error ||
                  Array.from(
                    { length: a.played.length },
                    (_, i) => a.played.end(i) - a.played.start(i),
                  ).reduce((sum, n) => sum + n, 0) <
                    0.85 * Math.min(a.duration, Number(a.dataset.duration)),
              )
              .map((a) => a.id),
          );
          process.stdout.write(JSON.stringify({ name, elapsed, gaps, missed }) + "\n");
          assert.deepEqual(missed, []);
          assert.ok(
            gaps.position >= seconds - 0.05 && elapsed < (seconds + 4) * 1000 && gaps.max < 1500,
          );
          await page.waitForSelector(play);
          const errors: [number, number][] = [];
          const rgb = [
            "-frames:v",
            "1",
            "-vf",
            "scale=90:160:flags=area",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
          ];
          for (const index of frames) {
            const target = index / fps;
            const requested = Date.now();
            await player.evaluate((el, t) => Reflect.get(el, "seek").call(el, t), target);
            await frame.waitForFunction(
              (t) => Math.abs(Reflect.get(window, "__player").getTime() - t) < 0.001,
              {},
              target,
            );
            await frame.evaluate(
              () =>
                new Promise<void>((done) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => done())),
                ),
            );
            const png = await player.screenshot();
            assert.ok(Date.now() - requested < 1500, name + " slow seek to " + target);
            const actual = decode(ffmpeg, ["-i", "pipe:0", ...rgb], png);
            const expected = decode(ffmpeg, ["-ss", String(target), "-i", video, ...rgb]);
            assert.equal(actual.length, expected.length);
            const mae =
              actual.reduce((sum, v, i) => sum + Math.abs(v - expected[i]!), 0) / actual.length;
            errors.push([index, Number(mae.toFixed(2))]);
          }
          process.stdout.write(
            JSON.stringify({ name, latency, time, voices: voices.length, errors }) + "\n",
          );

          assert.ok(
            errors.every(([, mae]) => mae < 15),
            name + " preview mismatch",
          );
        },
        { freshFolder: project, restoreFolder: true },
      );
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  }
}
