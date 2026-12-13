import assert from "node:assert/strict";
import { join } from "node:path";

export async function agentScript(entry: string) {
  const studio = join(import.meta.dir, "../../../apps/studio");
  const bundle = await Bun.build({
    entrypoints: [join(studio, "test", entry)],
    tsconfig: join(studio, "tsconfig.json"),
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const [script] = bundle.outputs;
  assert.ok(script);
  return script.text();
}
