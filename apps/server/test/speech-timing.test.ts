import { expect, test } from "bun:test";
import { narrationCueEvents, withNarration } from "@bestgen/hyperframes/editing";
import { resolveSpeechCues, speechWords } from "../src/features/narration/speech-timing";
import { synthesizeSpeech } from "../src/features/narration/narration.service";
import { fixtureMp3, withSpeechSettings } from "./speech-fixture";

test("RouterAI receives a WAV and returns word timestamps through the transcription endpoint", async () => {
  await withSpeechSettings(
    {
      provider: "routerai",
      model: "fixture/tts",
      voice: "fixture-voice",
      apiKey: "local-test-token",
    },
    async () => {
      const words = [{ word: "Фигура", start: 2.4, end: 2.9 }];
      const fetcher = (async (input: Request) => {
        const form = await input.formData();
        expect(input.url).toBe("https://routerai.ru/api/v1/audio/transcriptions");
        expect(form.get("file")).toBeInstanceOf(File);
        expect(form.get("response_format")).toBe("verbose_json");
        expect(form.getAll("timestamp_granularities[]")).toEqual(["word"]);
        return Response.json({ words });
      }) as typeof fetch;
      const audio = new Uint8Array([1, 2, 3]);
      expect(await speechWords(audio, fetcher)).toEqual(words);
      const withoutWords = Object.assign(async () => Response.json({ text: "Фигура" }), {
        preconnect: fetch.preconnect,
      });
      await expect(speechWords(audio, withoutWords)).rejects.toThrow("временные метки");
    },
  );
});

test("a timed cut uses the context of the spoken phrase and closes the preceding clip", () => {
  const source = `<main data-composition-id="main" data-duration="8">
      <section data-start="0" data-duration="4" data-track-index="1">Куб</section>
      <section data-start="4" data-duration="4" data-track-index="1" data-bestgen-cue="зелёный шар">Шар</section>
      <span data-start="0" data-duration="8" data-track-index="2">Фон</span>
    </main>`;
  const words = [
    { word: "зелёный", start: 0.4, end: 0.8 },
    { word: "куб", start: 0.8, end: 1.2 },
    { word: "Зеленый", start: 2.7, end: 3.1 },
    { word: "шар.", start: 3.1, end: 3.4 },
  ];
  const cues = narrationCueEvents(source);
  const starts = resolveSpeechCues(cues, words, 6);
  expect(starts.get("зелёный шар")).toBe(2.7);
  const updated = withNarration(source, "speech.wav", 6, { cueStarts: starts });
  expect(updated).toContain('data-start="0" data-duration="2.7" data-track-index="1"');
  expect(updated).toContain('data-start="2.7" data-duration="3.3" data-track-index="1"');
  expect(updated).toContain('data-start="0" data-duration="6" data-track-index="2"');
  expect(() => resolveSpeechCues([{ phrase: "зелёный", event: "Шар" }], words, 6)).toThrow(
    "повторяется",
  );
  expect(() => resolveSpeechCues([{ phrase: "красный", event: "Шар" }], words, 6)).toThrow(
    "не найдена",
  );
  expect(
    resolveSpeechCues(
      [{ phrase: "Kubernetes", event: "Kubernetes" }],
      [{ word: "Кубернетес", start: 2, end: 3 }],
      6,
      new Map([["Kubernetes", "Кубернетес"]]),
    ).get("Kubernetes"),
  ).toBe(2);
});

test("PolzaAI uses the selected provider for both speech and timestamps", async () => {
  await withSpeechSettings(
    { provider: "polza", model: "fixture/tts", voice: "fixture-voice", apiKey: "test-polza" },
    async () => {
      const sample = fixtureMp3();
      const audio = new Uint8Array([1, 2, 3]);
      const words = [{ word: "Фигура", start: 1.25, end: 1.75 }];
      const transport = Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          expect(request.headers.get("authorization")).toBe("Bearer test-polza");
          expect(request.headers.get("content-type")).toContain("application/json");
          const payload = await request.json();
          if (request.url === "https://polza.ai/api/v1/audio/speech") {
            expect(payload.input).toBe("Фигура");
            expect(payload.response_format).toBe("mp3");
            return new Response(sample);
          }
          expect(request.url).toBe("https://polza.ai/api/v1/audio/transcriptions");
          expect(payload).toMatchObject({
            file: "data:audio/wav;base64,AQID",
            response_format: "verbose_json",
            timestamp_granularities: ["word"],
          });
          return Response.json({ words });
        },
        { preconnect: fetch.preconnect },
      );
      expect(await synthesizeSpeech("Фигура", transport)).toEqual({
        bytes: sample,
        extension: "mp3",
        duration: expect.any(Number),
      });
      expect(await speechWords(audio, transport)).toEqual(words);
    },
  );
});
