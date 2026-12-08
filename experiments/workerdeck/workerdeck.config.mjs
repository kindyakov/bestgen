import { resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const trial = fileURLToPath(new URL(".", import.meta.url));
const require = createRequire(import.meta.url);
const codexPackage = require.resolve("@openai/codex-win32-x64/package.json", {
  paths: [require.resolve("@openai/codex/package.json")],
});
const codexExe = resolve(codexPackage, "../vendor/x86_64-pc-windows-msvc/bin/codex.exe");
export default {
  buildRunnerConfig: (request) => ({ ...request, codexPathOverride: codexExe }),
  webRoot: resolve(trial, "dist"),
  allowedCwdRoots: [resolve(trial, "scene")],
  profiles: [{ name: "codex", engine: "codex", defaults: { permissionMode: "acceptEdits" } }],
};
