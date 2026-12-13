import { childEnvironment } from "@bestgen/child-env";
import { expect, mock, test } from "bun:test";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planNarrationFragments } from "../src/features/narration/fragments/plan";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
const voice = { provider: "gemini", model: "gemini-2.5-pro-preview-tts", voice: "Kore" } as const;
const crashPhase = process.env.BESTGEN_TEST_FRAGMENT_CRASH_PHASE;
const wav = (seconds: number) => ({
  ...wrapNarrationPcm(new Uint8Array(48_000 * seconds)),
  extension: "wav" as const,
});

function options(directory: string, text = "Добро пожаловать.") {
  return {
    variantId: "variant",
    jobDirectory: join(directory, "job"),
    takesDirectory: join(directory, "takes"),
    plan: planNarrationFragments({ ...voice, text }),
  };
}

function hourlyOptions(directory: string) {
  const text = Array.from(
    { length: 60 },
    (_, i) => `Часть ${i + 1}. ` + "Текст для тестовой записи. ".repeat(20),
  ).join("\n\n");
  return options(directory, text);
}

async function fixture(operation: (directory: string) => Promise<void>) {
  const directory = await fs.mkdtemp(join(tmpdir(), "bestgen-narration-fragments-"));
  try {
    await operation(directory);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function terminateJob(directory: string, phase: string) {
  const child = Bun.spawn([process.execPath, "test", import.meta.path], {
    env: {
      ...childEnvironment(),
      BESTGEN_TEST_FRAGMENT_CRASH_PHASE: phase,
      BESTGEN_TEST_FRAGMENT_DIRECTORY: directory,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (code !== 17) throw new Error(`Ожидалось прерывание процесса. ${stdout}\n${stderr}`);
}

if (crashPhase) {
  test("terminated narration subprocess", async () => {
    const original = { ...fs };
    mock.module("node:fs/promises", () => ({
      ...original,
      async rename(from: string, to: string) {
        const journal =
          crashPhase === "prepared" && to.endsWith(".json")
            ? JSON.parse(await original.readFile(from, "utf8"))
            : undefined;
        await original.rename(from, to);
        if (journal?.state === "prepared" || (crashPhase === "saved" && to.endsWith(".wav")))
          process.exit(17);
      },
    }));
    const directory = process.env.BESTGEN_TEST_FRAGMENT_DIRECTORY!;
    const { runNarrationFragments } = await import("../src/features/narration/fragments/synthesis");
    const hourly = crashPhase === "hour";
    const job = {
      ...(hourly ? hourlyOptions(directory) : options(directory)),
      synthesize: async () => {
        await fs.appendFile(join(directory, "requests"), "accepted\n");
        if (crashPhase === "accepted") process.exit(17);
        return wav(hourly ? 60 : 1);
      },
    };
    if (hourly) {
      await fs.writeFile(job.jobDirectory, "Место сборки недоступно");
      await expect(runNarrationFragments(job)).rejects.toMatchObject({ kind: "local" });
      process.exit(17);
    }
    await runNarrationFragments(job);
  });
} else {
  for (const phase of ["prepared", "accepted", "saved"] as const) {
    test(`restart resolves a process exit in the ${phase} stage without unintended synthesis`, async () => {
      await fixture(async (directory) => {
        await terminateJob(directory, phase);
        const { runNarrationFragments, inspectNarrationFragments } =
          await import("../src/features/narration/fragments/synthesis");
        const job = {
          ...options(directory),
          synthesize: async () => {
            await fs.appendFile(join(directory, "requests"), "accepted\n");
            return wav(1);
          },
        };
        expect(await inspectNarrationFragments(job)).toMatchObject({
          ready: phase === "saved" ? 1 : 0,
          unknown: phase === "accepted" ? 1 : 0,
        });
        if (phase === "accepted") {
          await expect(runNarrationFragments(job)).rejects.toMatchObject({ kind: "unknown" });
          expect(await fs.readFile(join(directory, "requests"), "utf8")).toBe("accepted\n");
        }
        const result = await runNarrationFragments({
          ...job,
          allowUnknownRetry: phase === "accepted",
        });
        expect(result.duration).toBe(1);
        expect(await fs.readFile(join(directory, "requests"), "utf8")).toBe(
          phase === "accepted" ? "accepted\naccepted\n" : "accepted\n",
        );
        expect(await fs.readFile(result.path)).toEqual(Buffer.from(wav(1).bytes));
      });
    }, 15_000);
  }

  test("an hour of saved fragments can be rebuilt after a local assembly failure", async () => {
    await fixture(async (directory) => {
      const { runNarrationFragments, inspectNarrationFragments } =
        await import("../src/features/narration/fragments/synthesis");
      await terminateJob(directory, "hour");
      const job = hourlyOptions(directory);
      expect(await inspectNarrationFragments(job)).toMatchObject({
        total: 60,
        ready: 60,
        duration: 3600,
      });
      await fs.unlink(job.jobDirectory);
      const startRss = process.memoryUsage.rss();
      let peakRss = startRss;
      const sampling = setInterval(() => {
        peakRss = Math.max(peakRss, process.memoryUsage.rss());
      }, 5);
      const result = await runNarrationFragments({
        ...job,
        synthesize: async () => {
          throw new Error("Повторный синтез для готового фрагмента");
        },
      }).finally(() => clearInterval(sampling));
      expect(result.duration).toBe(3600);
      expect(await fs.readFile(join(directory, "requests"), "utf8")).toBe("accepted\n".repeat(60));
      expect((await fs.stat(result.path)).size).toBe(172_800_044);
      expect(peakRss - startRss).toBeLessThan(128 * 1024 * 1024);
    });
  }, 45_000);

  test("a request rejected for rate limiting is retried at most twice", async () => {
    await fixture(async (directory) => {
      const { runNarrationFragments, inspectNarrationFragments } =
        await import("../src/features/narration/fragments/synthesis");
      const { speechAdapters } =
        await import("../src/features/narration/providers/adapters/registry");
      const plan = planNarrationFragments({ ...voice, provider: "routerai", text: "Проверка." });
      const sent: number[] = [];
      const job = {
        ...options(directory),
        plan,
        synthesize: () =>
          speechAdapters.routerai.synthesize({
            token: "fixture",
            model: plan.model,
            voice: plan.voice,
            text: plan.fragments[0]!.synthesisText,
            fetcher: Object.assign(
              async () => {
                sent.push(Date.now());
                return new Response("{}", { status: 429, headers: { "Retry-After": "1" } });
              },
              { preconnect: () => {} },
            ),
          }),
      };
      await expect(runNarrationFragments(job)).rejects.toMatchObject({ kind: "rate_limit" });
      expect(sent).toHaveLength(3);
      expect(sent[1]! - sent[0]!).toBeGreaterThanOrEqual(1_000);
      expect(sent[2]! - sent[1]!).toBeGreaterThanOrEqual(2_000);
      expect(await inspectNarrationFragments(job)).toMatchObject({ ready: 0, unknown: 0 });
    });
  }, 10_000);

  test("jobs share two provider slots and collect out-of-order results in text order", async () => {
    await fixture(async (directory) => {
      const { runNarrationFragments } =
        await import("../src/features/narration/fragments/synthesis");
      let active = 0;
      let peak = 0;
      const text = Array.from(
        { length: 3 },
        (_, i) => `${i + 1}. Первый тезис. ` + "Текст для записи. ".repeat(20),
      ).join("\n\n");
      const plan = planNarrationFragments({ ...voice, provider: "polza", text });
      const synthesize = async (fragment: (typeof plan.fragments)[number]) => {
        active++;
        peak = Math.max(peak, active);
        const index = Number.parseInt(fragment.text, 10);
        await Bun.sleep(index === 1 ? 70 : 10);
        active--;
        const audio = wav(1);
        audio.bytes[44] = index;
        return audio;
      };
      const results = await Promise.all(
        ["editor", "chat"].map((origin) =>
          runNarrationFragments({ ...options(join(directory, origin)), plan, synthesize }),
        ),
      );
      expect(peak).toBe(2);
      for (const result of results) {
        expect(result.duration).toBe(3);
        const audio = await fs.readFile(result.path);
        expect([audio[44], audio[48_044], audio[96_044]]).toEqual([1, 2, 3]);
      }
    });
  });

  test("ordinary synthesis reuses a saved explicit take while a new take still synthesizes", async () => {
    await fixture(async (directory) => {
      const { runNarrationFragments } =
        await import("../src/features/narration/fragments/synthesis");
      const text = "Первый текст диктора.";
      const job = options(directory, text);
      let requests = 0;
      const synthesize = async () => {
        const audio = wav(1);
        audio.bytes[44] = ++requests;
        return audio;
      };
      const first = planNarrationFragments({ ...voice, text, forceNew: "requested-take" });
      await runNarrationFragments({ ...job, plan: first, synthesize });
      await runNarrationFragments({ ...job, synthesize });
      expect(requests).toBe(1);
      const second = planNarrationFragments({ ...voice, text, forceNew: "next-take" });
      await runNarrationFragments({ ...job, plan: second, synthesize });
      const continued = planNarrationFragments({ ...voice, text, previous: second });
      const result = await runNarrationFragments({ ...job, plan: continued, synthesize });
      expect(requests).toBe(2);
      expect((await fs.readFile(result.path))[44]).toBe(2);
    });
  });

  test("cancelling stops queued requests and keeps paid responses that still arrive", async () => {
    await fixture(async (directory) => {
      const { runNarrationFragments, inspectNarrationFragments } =
        await import("../src/features/narration/fragments/synthesis");
      const text = Array.from(
        { length: 3 },
        (_, i) => `Часть ${i + 1}. ` + "Текст для записи. ".repeat(24),
      ).join("\n\n");
      const job = options(directory, text);
      const controller = new AbortController();
      const active = Promise.withResolvers<void>();
      const finish = Promise.withResolvers<void>();
      let requests = 0;
      const running = runNarrationFragments({
        ...job,
        signal: controller.signal,
        synthesize: async () => {
          if (++requests === 2) active.resolve();
          await finish.promise;
          return wav(1);
        },
      });
      await active.promise;
      controller.abort();
      finish.resolve();
      await expect(running).rejects.toMatchObject({ name: "AbortError" });
      expect(requests).toBe(2);
      expect(await inspectNarrationFragments(job)).toMatchObject({
        total: 3,
        ready: 2,
        unknown: 0,
      });
      await runNarrationFragments({
        ...job,
        synthesize: async () => {
          requests++;
          return wav(1);
        },
      });
      expect(requests).toBe(3);
    });
  });
}
