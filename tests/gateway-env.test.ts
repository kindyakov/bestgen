import { expect, test } from "bun:test";
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

test("WorkerDeck gateway does not inherit narration keys", async () => {
  const root = await mkdtemp(join(tmpdir(), "bestgen-gateway-env-"));
  const packageDir = join(root, "packages/workerdeck/src");
  const modules = join(root, "node_modules");
  const capture = join(root, "gateway.json");
  const state = join(root, "state");
  const gateway = join(state, "workerdeck");
  const keys = [
    "BESTGEN_STATE_DIR",
    "BESTGEN_TEST_CAPTURE",
    "GEMINI_API_KEY",
    "ROUTERAI_API_KEY",
    "POLZA_API_KEY",
  ] as const;
  const previous = keys.map((key) => process.env[key]);
  try {
    await Promise.all(
      [
        packageDir,
        gateway,
        join(modules, "@bestgen/logging"),
        join(modules, "@workerdeck/client"),
        join(modules, "workerdeck"),
      ].map((path) => mkdir(path, { recursive: true })),
    );
    for (const file of ["gateway.ts", "agent-cli.ts", "codex-sandbox.ts"]) {
      await copyFile(
        join(import.meta.dir, "../packages/workerdeck/src", file),
        join(packageDir, file),
      );
    }
    await cp(join(import.meta.dir, "../packages/child-env"), join(modules, "@bestgen/child-env"), {
      recursive: true,
    });
    await writeFile(join(gateway, ".env.local"), "POLZA_API_KEY=fixture-gateway-dotenv");
    await writeFile(
      join(modules, "@bestgen/logging/package.json"),
      '{"name":"@bestgen/logging","main":"index.js","type":"module"}',
    );
    await writeFile(
      join(modules, "@bestgen/logging/index.js"),
      'export const logger = () => ({info(){},warn(){},error(){}}); export const errorKind = () => "error";',
    );
    await writeFile(
      join(modules, "@workerdeck/client/package.json"),
      '{"name":"@workerdeck/client","main":"index.js","type":"module"}',
    );
    await writeFile(
      join(modules, "@workerdeck/client/index.js"),
      `
      export const hostAuth = () => ({});
      export class WorkerDeckClient {
        async meta() {
          if (!(await Bun.file(process.env.BESTGEN_TEST_CAPTURE).exists())) throw Error("not started");
          return {};
        }
      }
    `,
    );
    await writeFile(
      join(modules, "workerdeck/package.json"),
      '{"name":"workerdeck","main":"index.js","type":"module"}',
    );
    await writeFile(join(modules, "workerdeck/index.js"), "");
    await writeFile(
      join(modules, "workerdeck/cli.mjs"),
      `
      await Bun.write(process.env.BESTGEN_TEST_CAPTURE, JSON.stringify({
        g: process.env.GEMINI_API_KEY, r: process.env.ROUTERAI_API_KEY,
        p: process.env.POLZA_API_KEY, sentinel: "started"
      }));
      await Bun.sleep(1500);
    `,
    );
    process.env.BESTGEN_STATE_DIR = state;
    process.env.BESTGEN_TEST_CAPTURE = capture;
    process.env.GEMINI_API_KEY = "test-g";
    process.env.ROUTERAI_API_KEY = "test-r";
    process.env.POLZA_API_KEY = "test-p";
    const { workerDeck } = await import(pathToFileURL(join(packageDir, "gateway.ts")).href);
    await workerDeck();
    expect(await Bun.file(capture).json()).toEqual({ sentinel: "started" });
    await Bun.sleep(1600);
  } finally {
    for (const [index, key] of keys.entries()) {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }
    await rm(root, { recursive: true, force: true });
  }
}, 15000);
