import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { childEnvironment } from "@bestgen/child-env";
import { api } from "../src/api";
import { post, waitForJob, withNarrationFixture } from "./narration-jobs/fixture";
import { listNarrationJobs, resumeNarrationJob } from "../src/features/narration/jobs/lifecycle";
import { createVoiceDialogue } from "../src/features/narration/takes/voices";
import {
  copyVariantNarration,
  saveVariantNarration,
} from "../src/features/narration/providers/settings/variant";
import { writePronunciationDictionary } from "../src/features/narration/persistence/pronunciation";
const dialogue = {
  id: "interview",
  speakers: [
    { id: "host", voice: "Puck" },
    { id: "guest", voice: "Kore" },
  ] as [{ id: string; voice: string }, { id: string; voice: string }],
  lines: [
    { speaker: "host", text: "Что такое Kubernetes?" },
    { speaker: "guest", text: "Оркестратор контейнеров.", instructions: "Чётко и уверенно" },
  ],
};

test("the editor re-records a saved dialogue with its original speakers and delivery", async () => {
  const requests: unknown[] = [];
  const provider = spyOn(globalThis, "fetch").mockImplementation(
    transport(async (request) => {
      requests.push(await request.json());
      return audio();
    }),
  );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const input = {
        ...dialogue,
        lines: [
          { speaker: "host", text: "Раз." },
          { speaker: "guest", text: "Два.", instructions: "Чётко и уверенно" },
        ],
      };
      const result = await createVoiceDialogue(
        workspace,
        input,
        new AbortController().signal,
        fetch,
        folder,
      );
      await Bun.write(join(folder, "narration.md"), "Раз.\nДва.");
      const fragmentsPath = path.replace(/jobs$/, "fragments");
      const {
        fragments: [fragment],
      } = await (await api.request(fragmentsPath)).json();
      expect(fragment.takes).toMatchObject([
        {
          id: result.take.id,
          dialogue: { speakers: input.speakers, lines: input.lines },
          compatible: true,
          settingsMatch: false,
        },
      ]);
      const repeat = await post(`${fragmentsPath}/${fragment.id}/takes`, {
        mode: "new",
        originalTake: result.take.id,
      });
      expect(repeat.status).toBe(200);
      await waitForJob(path, (await repeat.json()).id, "completed");
      expect(provider).toHaveBeenCalledTimes(2);
      expect(requests[1]).toEqual(requests[0]);
    });
  } finally {
    provider.mockRestore();
  }
});

async function withGemini(run: (folders: { variant: string; workspace: string }) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-dialogue-"));
  const variant = join(directory, "variant");
  const workspace = join(directory, "workspace");
  const previous = {
    BESTGEN_STATE_DIR: process.env.BESTGEN_STATE_DIR,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  };
  process.env.BESTGEN_STATE_DIR = join(directory, "state");
  process.env.GEMINI_API_KEY = "fixture-gemini-key";
  try {
    await mkdir(variant);
    await mkdir(workspace);
    await Bun.write(join(variant, "index.html"), "<main></main>");
    await saveVariantNarration(variant, {
      mode: "custom",
      settings: {
        provider: "gemini",
        model: "gemini-3.8-flash-lite-tts",
        voice: "Orus",
        instructions: "Спокойно",
      },
    });
    await copyVariantNarration(variant, workspace);
    await run({ variant, workspace });
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

function audio() {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "audio",
            mime_type: "audio/l16;rate=24000",
            data: Buffer.alloc(24_000, 1).toString("base64"),
          },
        ],
      },
    ],
  });
}

function transport(callback: (request: Request) => Promise<Response>): typeof fetch {
  return Object.assign(
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
      callback(new Request(input, init)),
    { preconnect: fetch.preconnect },
  );
}

test("a Gemini dialogue uses one request with two built-in voices and per-line pronunciation and delivery", async () => {
  await withGemini(async ({ variant, workspace }) => {
    await writePronunciationDictionary(workspace, [
      { word: "Kubernetes", pronunciation: "Кубернетис" },
    ]);
    const requests: unknown[] = [];
    const fetcher = transport(async (request) => {
      expect(request.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
      requests.push(await request.json());
      return audio();
    });
    const result = await createVoiceDialogue(
      workspace,
      dialogue,
      new AbortController().signal,
      fetcher,
      variant,
      workspace,
    );
    expect(requests).toEqual([
      {
        model: "gemini-3.8-flash-lite-tts",
        store: false,
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: "Что такое Кубернетис?",
                annotations: [{ type: "speech_metadata", speaker: "host", style: "Спокойно" }],
              },
              {
                type: "text",
                text: "Оркестратор контейнеров.",
                annotations: [
                  { type: "speech_metadata", speaker: "guest", style: "Чётко и уверенно" },
                ],
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: {
            speakers: [
              { speaker: "host", voice: "Puck" },
              { speaker: "guest", voice: "Kore" },
            ],
          },
        },
      },
    ]);
    expect(result).toMatchObject({
      id: dialogue.id,
      provider: "gemini",
      model: "gemini-3.8-flash-lite-tts",
      duration: 0.5,
    });
    expect(await Bun.file(join(workspace, result.file)).exists()).toBe(true);
    expect(await Bun.file(join(variant, result.file)).exists()).toBe(false);
  });
});

test("after a server restart, only Studio's confirmed retry dispatches an uncertain dialogue using its original snapshot", async () => {
  await withGemini(async ({ variant, workspace }) => {
    const url = new URL("../src/features/narration/takes/voices.ts", import.meta.url).href;
    const code = `
      import { createVoiceDialogue } from ${JSON.stringify(url)};
      const fetcher = async (request) => {
        console.log(JSON.stringify(await request.json()));
        await Bun.sleep(20000);
        throw new Error("The response was never received");
      };
      await createVoiceDialogue(
        ${JSON.stringify(workspace)}, ${JSON.stringify(dialogue)},
        new AbortController().signal, fetcher, ${JSON.stringify(variant)},
      );
    `;
    const child = Bun.spawn([process.execPath, "-e", code], {
      stdout: "pipe",
      stderr: "inherit",
      env: {
        ...childEnvironment(),
        BESTGEN_STATE_DIR: process.env.BESTGEN_STATE_DIR,
        GEMINI_API_KEY: "fixture-gemini-key",
      },
      timeout: 5000,
    });
    const reader = child.stdout.getReader();
    let request = "";
    try {
      const decoder = new TextDecoder();
      while (!request.includes("\n")) {
        const { done, value } = await reader.read();
        if (done) break;
        request += decoder.decode(value, { stream: true });
      }
      expect(JSON.parse(request).input[0].content[0].text).toBe("Что такое Kubernetes?");
    } finally {
      child.kill();
      await child.exited;
      reader.releaseLock();
    }

    const requests: unknown[] = [];
    const fetcher = transport(async (request) => {
      requests.push(await request.json());
      return audio();
    });
    const next = createVoiceDialogue(
      workspace,
      dialogue,
      new AbortController().signal,
      fetcher,
      variant,
    );
    await expect(next).rejects.toThrow("неизвестен");
    const { jobs } = await listNarrationJobs(variant);
    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    expect(job).toMatchObject({ status: "uncertain", readyFragments: 0, totalFragments: 1 });
    expect(await resumeNarrationJob(variant, job.id, {})).toMatchObject({ status: "uncertain" });
    expect(requests).toEqual([]);

    await writePronunciationDictionary(variant, [
      { word: "Kubernetes", pronunciation: "Кубернетис" },
    ]);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetcher;
    try {
      await resumeNarrationJob(variant, job.id, { allowUncertain: true });
      for (let tries = 0; tries < 200; tries++) {
        const { active } = await listNarrationJobs(variant);
        if (!active) break;
        await Bun.sleep(25);
      }
      expect((await listNarrationJobs(variant)).jobs[0]).toMatchObject({ status: "completed" });
      expect(requests).toEqual([JSON.parse(request)]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}, 12000);

test("a paid dialogue received while cancelling can be reused after discarding the turn workspace", async () => {
  await withGemini(async ({ variant, workspace }) => {
    let requests = 0;
    const controller = new AbortController();
    const received = transport(async () => {
      requests++;
      controller.abort();
      return audio();
    });
    await expect(
      createVoiceDialogue(workspace, dialogue, controller.signal, received, variant),
    ).rejects.toThrow();
    expect((await listNarrationJobs(variant)).jobs).toMatchObject([
      { status: "cancelled", hasAudio: true, readyFragments: 1, duration: 0.5 },
    ]);

    await rm(workspace, { recursive: true, force: true });
    await mkdir(workspace);
    const unexpected = transport(async () => {
      requests++;
      throw new Error("A saved response must be reused");
    });
    const retry = await createVoiceDialogue(
      workspace,
      dialogue,
      new AbortController().signal,
      unexpected,
      variant,
    );
    expect(requests).toBe(1);
    expect(retry.duration).toBe(0.5);
    expect(retry.file).toMatch(/\.wav$/);
    expect(await Bun.file(join(workspace, retry.file)).exists()).toBe(true);
    expect(await Bun.file(join(variant, "index.html")).text()).toBe("<main></main>");
  });
});
