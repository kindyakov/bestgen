import { parseArgs, stripVTControlCharacters } from "node:util";

type Result = { passed: number[]; failed: number[]; maxMs: number };

export function collect(results: Map<string, Result>, text: string, seed: number) {
  let file = "";
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    if (/^\d+ tests? failed:$/.test(line)) break;
    if (/\.(test|spec)\.[jt]sx?:$/.test(line)) file = line.slice(0, -1);
    const match = /^\((pass|fail)\) (.+?)(?: \[([\d.]+)ms\])?$/.exec(line);
    if (!match || !file) continue;
    const key = file + " — " + match[2];
    const row: Result = results.get(key) ?? { passed: [], failed: [], maxMs: 0 };
    row[match[1] === "pass" ? "passed" : "failed"].push(seed);
    row.maxMs = Math.max(row.maxMs, Number(match[3] ?? 0));
    results.set(key, row);
    count++;
  }
  return count;
}

export function summarize(results: Map<string, Result>) {
  const lines = [];
  for (const [name, row] of [...results].sort((a, b) => b[1].maxMs - a[1].maxMs)) {
    if (!row.failed.length && row.maxMs < 2000) continue;
    const status = row.failed.length ? (row.passed.length ? "FLAKY" : "FAILED") : "SLOW";
    lines.push(
      "- " +
        status +
        " " +
        name +
        " (" +
        row.maxMs +
        " ms max)" +
        (row.failed.length ? " failing seeds: " + row.failed.join(", ") : ""),
    );
  }
  return lines;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: { runs: { type: "string", default: "3" }, seed: { type: "string" } },
    allowPositionals: true,
  });
  const runs = Number(values.runs);
  const seed = Number(values.seed ?? 1 + Math.floor(Math.random() * 1e9));
  if (
    !Number.isInteger(runs) ||
    runs < 2 ||
    runs > 50 ||
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed + runs > 2147483647
  )
    throw Error("Expected --runs 2..50 and a positive 31-bit --seed.");
  const paths = positionals.length ? positionals : ["./apps/server/test/narration-jobs"];
  const report = ["# Test stability", paths.join(" ")];
  const results = new Map<string, Result>();
  let failed = false;
  for (let n = seed; n < seed + runs; n++) {
    const args = [process.execPath, "test", "--isolate", "--randomize", "--seed=" + n, ...paths];
    process.stdout.write("bun " + args.slice(1).join(" ") + "\n");
    const run = Bun.spawnSync(args, { env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
    const output = run.stderr.toString() + "\n" + run.stdout.toString();
    const count = collect(results, stripVTControlCharacters(output), n);
    const ok = run.exitCode === 0 && count > 0;
    report.push("- Seed " + n + " — " + count + " tests, " + (ok ? "OK" : "FAILED"));
    if (!ok) {
      failed = true;
      process.stderr.write(output);
    }
  }
  report.push("", ...summarize(results));
  const markdown = report.join("\n") + "\n";
  await Bun.write("release/stability.md", markdown);
  process.stdout.write(markdown);
  if (failed) process.exitCode = 1;
}
