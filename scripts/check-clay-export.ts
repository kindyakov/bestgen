import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { clayCuts, retimeClay } from "../tests/fixtures/clay-cut";
import { renderEnvironment } from "../packages/hyperframes/src/render";

const [folder, ...extra] = process.argv.slice(2);
if (!folder || folder.startsWith("-") || extra.length)
  throw new Error("Usage: bun scripts/check-clay-export.ts <Clay variant folder>");
const source = resolve(folder);
const original = await readFile(join(source, "index.html"), "utf8");
const require = createRequire(new URL("../packages/hyperframes/package.json", import.meta.url));
const cli = join(dirname(require.resolve("hyperframes/package.json")), "bin", "hyperframes.mjs");
const tmp = await realpath(tmpdir());
const work = await mkdtemp(join(tmp, "bestgen-clay-cut-"));
try {
  const project = join(work, "project");
  await mkdir(project);
  const env = await renderEnvironment(process.env, project);
  const ffmpeg = env.HYPERFRAMES_FFMPEG_PATH!;
  const ffprobe = env.HYPERFRAMES_FFPROBE_PATH!;
  for (const asset of new Set(
    [...original.matchAll(/\bsrc="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]!),
  )) {
    assert.match(asset, /^assets\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/);
    await mkdir(dirname(join(project, asset)), { recursive: true });
    await copyFile(join(source, asset), join(project, asset));
  }
  const marker =
    "<style>#scene-01::after,#scene-02::after{content:'';position:absolute;inset:0 auto auto 0;width:48px;height:48px;z-index:100}#scene-01::after{background:red}#scene-02::after{background:lime}</style>";
  for (const { name, cut, firstIncoming } of clayCuts) {
    await writeFile(
      join(project, "index.html"),
      retimeClay(original, cut).replace("</head>", marker + "</head>"),
    );
    const out = join(work, name + ".mp4");
    const child = Bun.spawn(
      [
        process.execPath,
        cli,
        "render",
        project,
        "--fps",
        "24",
        "--workers",
        "1",
        "--format",
        "mp4",
        "--crf",
        "12",
        "--start",
        "7",
        "--end",
        "7.167",
        "--output",
        out,
      ],
      { cwd: project, env, stdout: "inherit", stderr: "inherit" },
    );
    assert.equal(await child.exited, 0);
    function decode(binary: string, args: string[]) {
      const result = Bun.spawnSync([binary, ...args]);
      assert.equal(result.exitCode, 0, result.stderr.toString());
      return result.stdout;
    }
    const streams = JSON.parse(
      decode(ffprobe, ["-v", "error", "-show_streams", "-of", "json", out]).toString(),
    ).streams;
    assert.ok(
      streams.some(
        (s: { codec_type: string; r_frame_rate: string; nb_frames: string }) =>
          s.codec_type === "video" && s.r_frame_rate === "24/1" && s.nb_frames === "4",
      ),
    );
    assert.ok(streams.some((s: { codec_type: string }) => s.codec_type === "audio"));
    const rgb = (file: string, filter: string) =>
      decode(ffmpeg, [
        "-v",
        "error",
        "-i",
        file,
        "-an",
        "-vf",
        filter,
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ]);
    const markers = rgb(out, "crop=16:16:16:16,scale=1:1");
    assert.equal(markers.length, 12);
    for (let i = 0; i < 4; i++) {
      const [r, g] = [markers[3 * i]!, markers[3 * i + 1]!];
      assert.ok(
        i + 168 < firstIncoming ? r > 225 && g < 30 : g > 225 && r < 30,
        "Incorrect visible scene on frame " + (168 + i),
      );
    }
    // Compare the central artwork without the time marker, title or subtitles.
    const width = 216,
      height = 114;
    const strip = rgb(out, `scale=${width}:384:flags=area,crop=${width}:${height}:0:126`);
    const golden = fileURLToPath(new URL("../tests/fixtures/clay-24fps-cli.png", import.meta.url));
    const expected = rgb(golden, "null");
    assert.equal(expected.length, 2 * width * height * 3);
    assert.equal(strip.length, 4 * width * height * 3);
    function error(frame: number, phase: number) {
      let sum = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width * 3; x++)
          sum += Math.abs(
            strip[(frame * height + y) * width * 3 + x]! -
              expected[(2 * y + phase) * width * 3 + x]!,
          );
      return sum / (width * height * 3);
    }
    for (const phase of [0, 1]) {
      const frame = firstIncoming - 168 + phase;
      const difference = error(frame, phase);
      assert.ok(
        difference < 8 && difference < error(frame, 1 - phase),
        `Wrong Clay artwork on frame ${168 + frame}: expected phase MAE ${difference}, adjacent phase ${error(frame, 1 - phase)}`,
      );
    }
    process.stdout.write(`CLI Clay cut passed at ${cut}s, first incoming frame ${firstIncoming}\n`);
  }
} finally {
  assert.equal(dirname(await realpath(work)), tmp);
  await rm(work, { recursive: true, force: true, maxRetries: 3 });
}
