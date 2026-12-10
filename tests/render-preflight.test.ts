import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderEnvironment, renderMp4 } from "../packages/hyperframes/src/render";

test("export reports the missing FFprobe path before starting HyperFrames", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-missing-probe-"));
  const previous = process.env.BESTGEN_FFMPEG_DIR;
  const probe = join(directory, process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
  try {
    process.env.BESTGEN_FFMPEG_DIR = directory;
    const output = join(directory, "out.mp4");
    // A render started in this nonexistent composition would instead fail at spawn or project loading.
    await expect(renderMp4(join(directory, "missing-project"), output)).rejects.toThrow(probe);
    expect(await Bun.file(output).exists()).toBe(false);
    await writeFile(probe, "invalid executable");
    await expect(renderEnvironment()).rejects.toThrow(probe);
  } finally {
    if (previous === undefined) delete process.env.BESTGEN_FFMPEG_DIR;
    else process.env.BESTGEN_FFMPEG_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== "win32")(
  "auto-discovery ignores FFprobe inside the render directory",
  async () => {
    const project = await mkdtemp(join(tmpdir(), "bestgen-render-search-"));
    try {
      await writeFile(join(project, "ffprobe.exe"), "not a system tool");
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH"),
      );
      await expect(
        renderEnvironment(
          {
            ...env,
            PATH: project,
            BESTGEN_FFMPEG_DIR: "",
            HYPERFRAMES_FFMPEG_PATH: "",
            HYPERFRAMES_FFPROBE_PATH: "",
          },
          project,
        ),
      ).rejects.toThrow("Для экспорта требуется ffprobe.exe");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  },
);
