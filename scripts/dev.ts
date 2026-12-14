import { createRequire } from "node:module";
import { join } from "node:path";
import { childEnvironment } from "@bestgen/child-env";

const next = createRequire(join(process.cwd(), "apps/studio/package.json")).resolve(
  "next/dist/bin/next",
);
const server = Bun.spawn([process.execPath, "--watch", "src/index.ts"], {
  cwd: "apps/server",
  env: { ...process.env, BESTGEN_INTERACTIVE_DEV: "1" },
  stdout: "inherit",
  stderr: "inherit",
});
const studio = Bun.spawn(
  [
    process.execPath,
    "--no-env-file",
    "--bun",
    next,
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3030",
  ],
  {
    cwd: "apps/studio",
    env: childEnvironment(),
    stdout: "inherit",
    stderr: "inherit",
  },
);
const children = [server, studio];
const stop = () => children.forEach((child) => child.kill());
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  process.exitCode = await Promise.race(children.map((child) => child.exited));
} finally {
  stop();
  await Promise.all(children.map((child) => child.exited));
}
