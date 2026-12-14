import { mkdir, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const checkout = resolve(process.env.BESTGEN_METRICS_CHECKOUT ?? process.cwd());
const fromCheckout = (path: string) => pathToFileURL(join(checkout, path)).href;
const output = resolve(Bun.argv[2] ?? "");
const resultsFile = join(output, "results.json");
if (!(await Bun.file(resultsFile).exists()))
  throw new Error("Provide the run-* directory as an argument");
const results = await Bun.file(resultsFile).json();
const log = (await Bun.file(join(output, "server.log")).text())
  .trim()
  .split(/\r?\n/)
  .filter((line) => line.startsWith("{"))
  .map((line) => JSON.parse(line));

process.env.BESTGEN_STATE_DIR = join(output, "verification-state");
const { openProject } = await import(
  fromCheckout("apps/server/src/features/projects/project.service.ts")
);
const control = join(output, "control-project");
await mkdir(control, { recursive: true });
await openProject(control);

async function sourceTree(folder: string) {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true });
  const files = entries.filter(
    (entry) => entry.isFile() && entry.name !== ".bestgen-file-transaction.lock",
  );
  const digests = await Promise.all(
    files.map(async (entry) => {
      const path = join(entry.parentPath, entry.name);
      const digest = new Bun.CryptoHasher("sha256")
        .update(await Bun.file(path).bytes())
        .digest("hex");
      return [relative(folder, path), digest] as const;
    }),
  );
  return digests.sort(([a], [b]) => a.localeCompare(b));
}

const baseline = await sourceTree(control);
const rate = (n: number) => +(n / 1000).toFixed(3);
const summary = [];
for (const result of results) {
  const { mode, projectId, firstMs, replyMs, lastSession, guideReads, attempts, evidence, error } =
    result;
  if (error) {
    summary.push({ mode, error });
    continue;
  }
  const exactSources =
    JSON.stringify(baseline) ===
    JSON.stringify(await sourceTree(join(output, mode, "water-travel")));
  const serviceMs = log
    .filter(({ projectId: id, msg }) => id === projectId && msg === "turn.completed")
    .map(({ durationMs }) => durationMs);
  const browserMetricComparison = serviceMs.reduce((sum, durationMs) => sum + durationMs, 0);
  const {
    input,
    output: outputTokens,
    cacheRead,
    cacheWrite5m,
    cacheWrite1h,
  } = lastSession.usage["gpt-5.6-luna"];
  const record = {
    mode,
    turns: lastSession.turns,
    apiSeconds: [rate(firstMs), rate(replyMs), rate(firstMs + replyMs)],
    serviceSeconds: [...serviceMs.map(rate), rate(browserMetricComparison)],
    inputTotal: input + cacheRead + cacheWrite5m + cacheWrite1h,
    inputUncached: input,
    cacheRead,
    cacheWrite5m,
    cacheWrite1h,
    outputTokens,
    guideReads,
    attempts,
    exactSources,
    evidence: { ...evidence, projectUnchanged: exactSources },
  };
  if (mode === "express" && attempts.filter((attempt: any) => attempt.messages).length === 2) {
    const { compileSurface } = await import(
      fromCheckout("apps/server/src/features/agent-turns/interactive/compile-surface.ts")
    );
    try {
      const firstIndex = attempts.findIndex((attempt: any) => attempt.messages);
      const secondIndex = attempts.findLastIndex((attempt: any) => attempt.messages);
      const read = (index: number) =>
        Bun.file(join(output, "express", "publication-" + (index + 1) + ".txt")).text();
      const first = compileSurface(await read(firstIndex));
      const second = compileSurface(await read(secondIndex), [first]);
      Object.assign(record, {
        productionExpressCompiler: {
          surfaceId: second.surfaceId,
          messages: second.messages.length,
        },
      });
    } catch (error) {
      Object.assign(record, { productionExpressCompilerError: String(error) });
    }
  }
  summary.push(record);
}
const text = JSON.stringify({ baseline, summary }, null, 2);
await Bun.write(join(output, "summary.json"), text);
console.log(text);
