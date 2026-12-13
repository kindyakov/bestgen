import { expect, spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../../src/api";
import { wrapNarrationPcm } from "../../src/features/narration/audio/wave";
import userFiles from "../../src/infrastructure/user-files.json";

export const wav = wrapNarrationPcm(new Uint8Array(48_000)).bytes;
export const composition =
  '<!doctype html><html><body><main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180"></main></body></html>';

export function speechResponse(audio = wav) {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          { type: "audio", mime_type: "audio/wav", data: Buffer.from(audio).toString("base64") },
        ],
      },
    ],
  });
}

export function wordsResponse(words: string[]) {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: words.join(" "),
            annotations: words.map((text, index) => ({
              type: "word_info",
              text,
              start_offset: `${index / 10}s`,
              end_offset: `${(index + 1) / 10}s`,
            })),
          },
        ],
      },
    ],
  });
}

export function post(path: string, input: object) {
  return api.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function waitForJob(path: string, id: string, expected: string) {
  let state: { status: string; message?: string } | undefined;
  for (let attempt = 0; attempt < 100; attempt++) {
    const { jobs } = await (await api.request(path)).json();
    state = jobs.find((job: { id: string }) => job.id === id);
    if (state?.status === expected) break;
    await Bun.sleep(20);
  }
  expect(state).toMatchObject({ status: expected });
}

export async function withNarrationFixture(
  run: (input: { folder: string; workspace: string; path: string }) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-jobs-"));
  const folder = join(directory, "project");
  const workspace = join(directory, "agent");
  const previousState = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.BESTGEN_STATE_DIR = join(directory, "state");
  process.env.GEMINI_API_KEY = "fixture-narration-key";
  const keyring = spyOn(Bun.secrets, "get").mockResolvedValue(null);
  try {
    await Bun.write(
      join(process.env.BESTGEN_STATE_DIR, userFiles.settings),
      JSON.stringify({
        provider: "gemini",
        providers: { gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" } },
      }),
    );
    await Bun.write(join(folder, "narration.md"), "Первый текст диктора.");
    await Bun.write(join(folder, "index.html"), composition);
    await Bun.write(join(workspace, "index.html"), composition);
    const open = await post("/projects/open", { folder });
    expect(open.status).toBe(200);
    const { projectId } = await open.json();
    await run({ folder, workspace, path: `/projects/${projectId}/narration/jobs` });
  } finally {
    keyring.mockRestore();
    if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousState;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    await rm(directory, { recursive: true, force: true });
  }
}
