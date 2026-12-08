import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the project build command bundles a browser entry in a folder with spaces and Cyrillic", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen сборка "));
  try {
    const web = join(directory, "web");
    await mkdir(web);
    await writeFile(join(web, "main.ts"), 'document.title = "Готово";');
    await writeFile(
      join(web, "index.html"),
      '<!doctype html><meta charset="utf-8"><script type="module" src="./main.ts"></script>',
    );
    await writeFile(
      join(directory, "package.json"),
      await Bun.file(new URL("../package.json", import.meta.url)).text(),
    );
    await mkdir(join(directory, "scripts"));
    await writeFile(
      join(directory, "scripts", "build.ts"),
      await Bun.file(new URL("../scripts/build.ts", import.meta.url)).text(),
    );
    const build = Bun.spawn([process.execPath, "run", "build", "./web/index.html"], {
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, errors] = await Promise.all([build.exited, new Response(build.stderr).text()]);
    expect(exitCode, errors).toBe(0);
    const html = await readFile(join(directory, "dist", "index.html"), "utf8");
    const js = html.match(/src="([^"]+\.js)"/)?.[1];
    expect(js).toBeDefined();
    expect(await readFile(join(directory, "dist", js!), "utf8")).toContain("document.title");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
