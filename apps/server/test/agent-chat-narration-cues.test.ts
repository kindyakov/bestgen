import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

const model = "gemini-3.8-flash-lite-tts";
const transcribe = "gemini-transcribe-1";
const words = ["Первый", "текст", "диктора"];

function providerResponse(requestedModel: string) {
  const content =
    requestedModel === transcribe
      ? {
          type: "text",
          text: words.join(" "),
          annotations: words.map((text, index) => ({
            type: "word_info",
            text,
            start_offset: `${index / 10}s`,
            end_offset: `${(index + 1) / 10}s`,
          })),
        }
      : {
          type: "audio",
          mime_type: "audio/l16;rate=24000",
          data: Buffer.alloc(48_000, 30).toString("base64"),
        };
  return Response.json({
    status: "completed",
    steps: [{ type: "model_output", content: [content] }],
  });
}

async function publishedComposition(folder: string) {
  const html = await Bun.file(join(folder, "index.html")).text();
  const wav = html.match(/id="bestgen-narration" src="([^"]+)"/)?.[1];
  const timing = html.match(/data-bestgen-timing="([^"]+)"/)?.[1];
  if (!wav || !timing) throw new Error("Composition has no published recording or timing.");
  return {
    html,
    wav,
    timing,
    marks: await Bun.file(join(folder, timing)).json(),
  };
}

test("chat replaces and undoes phrase timings on the same WAV, with no change on interruption", async () => {
  const calls: string[] = [];
  const fixture = await chatFixture(async (request) => {
    const body = await request.json();
    calls.push(body.model);
    return providerResponse(body.model);
  });
  try {
    await fixture.request(
      "/narration/settings",
      { provider: "gemini", model, voice: "Orus" },
      "PUT",
    );
    await Bun.write(join(fixture.folder, "narration.md"), words.join(" "));
    await Bun.write(
      join(fixture.folder, "index.html"),
      '<main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180">' +
        '<section class="clip" id="caption" data-start="0.5" data-duration="0.5" data-track-index="0" data-bestgen-cue="текст"></section></main>',
    );
    await fixture.send("Озвучь текст и синхронизируй монтаж.", async ({ voice }) => {
      const { fragments } = await voice<{ fragments: { id: string }[] }>({
        operation: "fragments",
      });
      expect(
        await voice({ operation: "take", fragment: fragments[0]!.id, mode: "reuse" }),
      ).toMatchObject({
        take: expect.any(String),
      });
      expect(await voice({ operation: "sync", allowRecognition: true })).toMatchObject({
        file: expect.any(String),
      });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    const original = await publishedComposition(fixture.folder);
    expect(original.marks.cues).toEqual([{ phrase: "текст", start: 0.1 }]);
    expect(calls).toEqual([model, transcribe]);

    async function retime({ workspace, voice }: Parameters<Parameters<typeof fixture.send>[1]>[0]) {
      expect(await voice({ operation: "recording" })).toMatchObject({
        source: original.wav,
        canTranscribe: true,
        hasTranscript: true,
      });
      expect(await voice({ operation: "check", mode: "text" })).toEqual({ text: words.join(" ") });
      await Bun.write(
        join(workspace, "index.html"),
        original.html.replace('data-bestgen-cue="текст"', 'data-bestgen-cue="диктора"'),
      );
      expect(await voice({ operation: "sync" })).toMatchObject({ file: original.wav });
      const changed = await publishedComposition(workspace);
      expect(changed.timing).not.toBe(original.timing);
      expect(changed.marks.cues).toEqual([{ phrase: "диктора", start: 0.2 }]);
    }

    const staged = Promise.withResolvers<void>();
    await fixture.send("Перенеси монтажную метку на слово «диктора».", async (turn) => {
      await retime(turn);
      staged.resolve();
      await turn.interrupted;
    });
    const stopping = fixture.waitForIdle();
    await Promise.race([
      staged.promise,
      stopping.then(() => {
        throw new Error("The chat finished before staging the new timings.");
      }),
    ]);
    await fixture.interrupt();
    await stopping;
    await fixture.restart();
    expect(await publishedComposition(fixture.folder)).toEqual(original);

    await fixture.send("Примени новые метки к той же записи.", retime);
    const applied = await fixture.waitForIdle();
    expect(applied.issue).toBeUndefined();
    const updated = await publishedComposition(fixture.folder);
    expect(updated.wav).toBe(original.wav);
    expect(updated.timing).not.toBe(original.timing);
    expect(updated.marks.cues).toEqual([{ phrase: "диктора", start: 0.2 }]);
    expect(applied.undo).toBeString();
    await fixture.undo(applied.undo!);
    await fixture.restart();
    expect(await publishedComposition(fixture.folder)).toEqual(original);
    expect(await Bun.file(join(fixture.folder, original.wav)).exists()).toBe(true);
    expect(calls).toEqual([model, transcribe]);
  } finally {
    await fixture.close();
  }
}, 40_000);
