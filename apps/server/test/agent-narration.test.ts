import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

const settings = {
  provider: "gemini",
  model: "gemini-3.8-flash-lite-tts",
  voice: "Orus",
  instructions: "Спокойно",
};
const fragmentRequest = { operation: "fragments" };
type Fragment = { id: string; text: string; synthesisText: string; activeTake?: string };
type Fragments = { fragments: Fragment[] };

function audio(fill: number) {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "audio",
            mime_type: "audio/l16;rate=24000",
            data: Buffer.alloc(24_000, fill).toString("base64"),
          },
        ],
      },
    ],
  });
}

function geminiSettings(fixture: Awaited<ReturnType<typeof chatFixture>>) {
  return fixture.request("/narration/settings", settings, "PUT");
}

test("chat places a native two-voice dialogue with a single request and keeps author defaults after a rejection", async () => {
  const calls: object[] = [];
  const fixture = await chatFixture(async (request) => {
    expect(new URL(request.url).pathname).toBe(
      "/provider/generativelanguage.googleapis.com/v1beta/interactions",
    );
    calls.push(await request.json());
    return calls.length === 1 ? audio(3) : new Response("fixture-gemini-key", { status: 422 });
  });
  const dialogue = {
    operation: "dialogue",
    id: "interview",
    speakers: [
      { id: "host", voice: "Puck" },
      { id: "guest", voice: "Kore" },
    ],
    lines: [
      { speaker: "host", text: "Что такое Kubernetes?" },
      { speaker: "guest", text: "Оркестратор контейнеров.", instructions: "Чётко" },
    ],
  };
  try {
    await geminiSettings(fixture);
    const original = await fixture.request(
      "/projects/" + fixture.projectId + "/narration/settings",
    );
    let file = "";
    await fixture.send(
      "Создай диалог двух дикторов и добавь его в монтаж.",
      async ({ workspace, voice }) => {
        const connection = await voice({ operation: "settings" });
        expect(JSON.stringify(connection)).not.toContain("fixture-gemini-key");
        const result = await voice<{ file: string; duration: number }>(dialogue);
        expect(result).toMatchObject({ duration: 0.5, provider: "gemini", model: settings.model });
        file = result.file;
        await writeFile(
          join(workspace, "index.html"),
          '<main id="main" data-composition-id="main" data-width="1280" data-height="720"><audio id="dialogue" src="' +
            file +
            '" data-start="0" data-duration="0.5" data-track-index="1"></audio></main>',
        );
      },
    );
    const applied = await fixture.waitForIdle();
    expect(applied.issue).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      model: settings.model,
      generation_config: {
        speech_config: {
          speakers: [
            { speaker: "host", voice: "Puck" },
            { speaker: "guest", voice: "Kore" },
          ],
        },
      },
      input: [
        {
          content: [
            {
              text: "Что такое Kubernetes?",
              annotations: [{ speaker: "host", style: "Спокойно" }],
            },
            {
              text: "Оркестратор контейнеров.",
              annotations: [{ speaker: "guest", style: "Чётко" }],
            },
          ],
        },
      ],
    });
    expect(await Bun.file(join(fixture.folder, file)).exists()).toBe(true);
    const composition = await readFile(join(fixture.folder, "index.html"), "utf8");
    expect(composition).toContain(file);
    await fixture.send("Создай новый диалог с другим вопросом.", async ({ voice }) => {
      const result = await voice<{ error: string }>({
        ...dialogue,
        lines: [{ speaker: "host", text: "Другой вопрос?" }, dialogue.lines[1]],
      });
      expect(result.error).toContain("422");
      expect(result.error).not.toContain("fixture-gemini-key");
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(await readFile(join(fixture.folder, "index.html"), "utf8")).toBe(composition);
    expect(await fixture.request("/projects/" + fixture.projectId + "/narration/settings")).toEqual(
      original,
    );
  } finally {
    await fixture.close();
  }
}, 30_000);

test("chat fixes Kubernetes in the second paragraph and reuses the first and third takes", async () => {
  const calls: string[] = [];
  const fixture = await chatFixture(async (request) => {
    expect(new URL(request.url).pathname).toBe(
      "/provider/generativelanguage.googleapis.com/v1beta/interactions",
    );
    const { input } = (await request.json()) as { input: { content: { text: string }[] }[] };
    calls.push(input[0]!.content[0]!.text);
    return audio(calls.length);
  });
  const paragraphs = [
    "Первый абзац. " + "Текст для проверки записи. ".repeat(11).trim(),
    "Этот абзац объясняет Kubernetes. " + "Текст для проверки произношения. ".repeat(10).trim(),
    "Третий абзац. " + "Текст для проверки повторного монтажа. ".repeat(10).trim(),
  ];
  const narration = paragraphs.join("\n\n");
  try {
    await geminiSettings(fixture);
    await writeFile(join(fixture.folder, "narration.md"), narration);
    await fixture.send("Озвучь три абзаца и собери дорожку.", async ({ voice }) => {
      const { fragments } = await voice<Fragments>(fragmentRequest);
      expect(fragments.map(({ text }) => text)).toEqual(paragraphs);
      for (const fragment of fragments) {
        expect(
          await voice({ operation: "take", fragment: fragment.id, mode: "reuse" }),
        ).toMatchObject({
          take: expect.any(String),
        });
      }
      expect(await voice({ operation: "assemble" })).toMatchObject({ file: expect.any(String) });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    const fragmentsPath = "/projects/" + fixture.projectId + "/narration/fragments";
    const baseline = ((await fixture.request(fragmentsPath)) as Fragments).fragments;
    expect(baseline.map(({ activeTake }) => activeTake)).toEqual([
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    expect(calls).toEqual(paragraphs);
    const originalComposition = await readFile(join(fixture.folder, "index.html"), "utf8");

    await fixture.send(
      "Исправь произношение Kubernetes только во втором абзаце и обнови дорожку.",
      async ({ voice }) => {
        await voice({
          operation: "pronunciation",
          entries: [{ word: "Kubernetes", pronunciation: "Кубернетис" }],
        });
        const { fragments } = await voice<Fragments>(fragmentRequest);
        expect(fragments.map(({ synthesisText }) => synthesisText)).toEqual([
          paragraphs[0]!,
          paragraphs[1]!.replace("Kubernetes", "Кубернетис"),
          paragraphs[2]!,
        ]);
        expect(await voice({ operation: "plan" })).toMatchObject({
          newFragments: 1,
          readyFragments: 2,
        });
        const target = fragments[1]!;
        const { take } = await voice<{ take: string }>({
          operation: "take",
          fragment: target.id,
          mode: "reuse",
        });
        expect(take).toEqual(expect.any(String));
        expect(await voice({ operation: "select", fragment: target.id, take })).toHaveProperty(
          "fragments",
        );
        expect(await voice({ operation: "assemble" })).toMatchObject({ file: expect.any(String) });
      },
    );
    const applied = await fixture.waitForIdle();
    expect(applied.issue).toBeUndefined();
    const updated = ((await fixture.request(fragmentsPath)) as Fragments).fragments;
    expect(updated[0]?.activeTake).toBe(baseline[0]?.activeTake);
    expect(updated[1]?.activeTake).not.toBe(baseline[1]?.activeTake);
    expect(updated[2]?.activeTake).toBe(baseline[2]?.activeTake);
    expect(calls).toEqual([...paragraphs, paragraphs[1]!.replace("Kubernetes", "Кубернетис")]);
    expect(await readFile(join(fixture.folder, "narration.md"), "utf8")).toBe(narration);
    expect(await readFile(join(fixture.folder, "index.html"), "utf8")).not.toBe(
      originalComposition,
    );
    expect(applied.undo).toBeString();
    await fixture.undo(applied.undo!);
    expect(await readFile(join(fixture.folder, "index.html"), "utf8")).toBe(originalComposition);
    expect(((await fixture.request(fragmentsPath)) as Fragments).fragments[1]?.activeTake).toBe(
      baseline[1]?.activeTake,
    );
    expect(calls).toHaveLength(4);
  } finally {
    await fixture.close();
  }
}, 30_000);
