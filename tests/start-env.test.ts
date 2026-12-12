import { expect, test } from "bun:test";
import { childEnvironment } from "@bestgen/child-env";
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const mode of ["desktop", "dev"] as const)
  test(`${mode} launcher sends narration keys to API but not to Next.js`, async () => {
    const root = await mkdtemp(join(tmpdir(), "bestgen-start-env-"));
    const scripts = join(root, "scripts");
    const server = join(root, mode === "desktop" ? "apps/server/dist" : "apps/server/src");
    const studio = join(root, "apps/studio");
    const next = join(studio, "node_modules/next/dist/bin");
    const apiCapture = join(root, "api.json");
    const nextCapture = join(root, "next.json");
    const port = () => {
      const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
      const result = listener.port;
      listener.stop();
      return result;
    };
    try {
      await Promise.all(
        [scripts, server, next, join(studio, ".next")].map((path) =>
          mkdir(path, { recursive: true }),
        ),
      );
      for (const file of ["start.ts", "dev.ts"]) {
        await copyFile(join(import.meta.dir, "../scripts", file), join(scripts, file));
      }
      await cp(
        join(import.meta.dir, "../packages/child-env"),
        join(root, "node_modules/@bestgen/child-env"),
        { recursive: true },
      );
      await writeFile(
        join(scripts, "desktop-ports.ts"),
        `export const desktopPorts = { api: "${port()}", studio: "${port()}", workerDeck: "${port()}" };`,
      );
      await writeFile(join(studio, ".next/BUILD_ID"), "fixture");
      await writeFile(join(studio, "package.json"), "{}");
      await writeFile(join(studio, ".env.local"), "GEMINI_API_KEY=fixture-studio-dotenv");
      await writeFile(join(studio, "node_modules/next/package.json"), '{"name":"next"}');
      const capture = `
      const values = { g: process.env.GEMINI_API_KEY, r: process.env.ROUTERAI_API_KEY, p: process.env.POLZA_API_KEY, sentinel: process.env.BESTGEN_TEST_SENTINEL };
      await Bun.write(process.env.BESTGEN_TEST_FILE, JSON.stringify(values));
      await Bun.sleep(2000);
    `;
      await writeFile(
        join(server, mode === "desktop" ? "index.js" : "index.ts"),
        capture.replace("BESTGEN_TEST_FILE", "BESTGEN_TEST_API"),
      );
      await writeFile(
        join(next, "next"),
        capture.replace("BESTGEN_TEST_FILE", "BESTGEN_TEST_NEXT"),
      );
      const credentials = {
        GEMINI_API_KEY: "test-g",
        ROUTERAI_API_KEY: "test-r",
        POLZA_API_KEY: "test-p",
      };
      const child = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          join(scripts, mode === "desktop" ? "start.ts" : "dev.ts"),
          ...(mode === "desktop" ? ["--desktop", "--narration-env-stdin"] : []),
        ],
        {
          cwd: root,
          env: {
            ...childEnvironment(),
            ...(mode === "dev" ? credentials : {}),
            BESTGEN_TEST_SENTINEL: "ok",
            BESTGEN_TEST_API: apiCapture,
            BESTGEN_TEST_NEXT: nextCapture,
          },
          stdout: "ignore",
          stdin: mode === "desktop" ? new Blob([JSON.stringify(credentials)]) : "ignore",
          stderr: "pipe",
        },
      );
      const stderr = await new Response(child.stderr).text();
      await child.exited;
      if (!(await Bun.file(apiCapture).exists())) throw new Error(stderr);
      if (!(await Bun.file(nextCapture).exists())) throw new Error(stderr);
      expect(await Bun.file(apiCapture).json()).toEqual({
        g: "test-g",
        r: "test-r",
        p: "test-p",
        sentinel: "ok",
      });
      expect(await Bun.file(nextCapture).json()).toEqual({ sentinel: "ok" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 15000);
