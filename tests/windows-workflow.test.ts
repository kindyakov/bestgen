import { expect, test } from "bun:test";
import { collect, summarize } from "../scripts/test-stability";

type Job = {
  needs?: string[] | string;
  if?: string;
  concurrency?: { queue: string };
  steps: { name?: string; run?: string; if?: string; uses?: string }[];
};
const flow = Bun.YAML.parse(
  await Bun.file(new URL("../.github/workflows/windows.yml", import.meta.url)).text(),
) as {
  jobs: Record<"build" | "desktop" | "preview" | "publish", Job>;
  concurrency: { queue: string };
};
const { build, desktop, preview, publish } = flow.jobs;

test("publishing needs both Windows jobs and a version tag", () => {
  expect(flow.concurrency.queue).toBe("max");
  expect(preview.concurrency?.queue).toBe("max");
  for (const job of [preview, publish]) expect(job.needs).toEqual(["build", "desktop"]);
  expect(publish.if).toBe("startsWith(github.ref, 'refs/tags/v')");
  expect(publish.steps.some((step) => step.run === "./.github/scripts/release-windows.ps1")).toBe(
    true,
  );
  expect(desktop.needs).toBe("build");
});

test("verified sources still build, exercise, and attest release artifacts", () => {
  for (const command of [
    "bun run verify",
    "bun run test:browser",
    "bun run check:workflows",
    "./.github/scripts/test-preview.ps1",
  ]) {
    expect(build.steps.find((step) => step.run === command)?.if).toBe(
      "steps.verification.outputs.verified != 'true'",
    );
  }
  expect(build.steps.find((step) => step.run === "bun run build")?.if).toBe(
    "steps.verification.outputs.verified == 'true'",
  );
  for (const [job, name] of [
    [build, "Verify the extracted package"],
    [desktop, "Build the Tauri installer"],
    [desktop, "Exercise the interactive installer"],
    [desktop, "Verify network installation, in-app update and WebView2 restart"],
  ] as const) {
    const step = job.steps.find((s) => s.name === name);
    expect(step).toBeDefined();
    expect(step?.if).toBeUndefined();
  }
  for (const job of [build, desktop])
    expect(job.steps.find((step) => step.uses?.startsWith("actions/attest@"))?.if).toBe(
      "startsWith(github.ref, 'refs/tags/v')",
    );
});

test("stability separates intermittent, persistent and slow tests across files", () => {
  const results = new Map();
  collect(
    results,
    "a.test.ts:\n(fail) sample [100ms]\n(pass) slow [2100.10ms]\nb.test.ts:\n(fail) sample",
    1,
  );
  collect(results, "a.test.ts:\n(pass) sample [8ms]\nb.test.ts:\n(fail) sample", 2);
  const report = summarize(results).join("\n");
  expect(report).toContain("FLAKY a.test.ts — sample (100 ms max) failing seeds: 1");
  expect(report).toContain("FAILED b.test.ts — sample (0 ms max) failing seeds: 1, 2");
  expect(report).toContain("SLOW a.test.ts — slow");
});

test("stability does not attribute Bun's failure summary to the last file", () => {
  const results = new Map();
  const count = collect(
    results,
    "a.test.ts:\n(fail) first\nb.test.ts:\n(pass) second\n\n1 tests failed:\n(fail) first",
    1,
  );
  expect(count).toBe(2);
  expect(summarize(results)).toEqual(["- FAILED a.test.ts — first (0 ms max) failing seeds: 1"]);
});
