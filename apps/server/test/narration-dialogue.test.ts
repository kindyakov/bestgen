import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

async function withGemini(
  run: (folders: { variant: string; workspace: string; directory: string }) => Promise<void>,
) {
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
    await run({ variant, workspace, directory });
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
