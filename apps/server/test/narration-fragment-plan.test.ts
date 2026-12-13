import { expect, test } from "bun:test";
import { planNarrationFragments } from "../src/features/narration/narration-fragment-plan";

const voice = { provider: "gemini", model: "gemini-2.5-pro-preview-tts", voice: "Kore" } as const;

test("short narration is a single fragment and unused pronunciation rules leave it reusable", () => {
  const text = "Знакомимся с API.\n\nПродолжаем знакомство.";
  const pronunciation = [{ word: "API", pronunciation: "эй-пи-ай" }];
  const first = planNarrationFragments({ ...voice, text, pronunciation });
  const second = planNarrationFragments({
    ...voice,
    text,
    pronunciation: [...pronunciation, { word: "HTML", pronunciation: "эйч-ти-эм-эл" }],
  });
  expect(first.fragments).toHaveLength(1);
  expect(first.fragments[0]).toMatchObject({
    text,
    synthesisText: "Знакомимся с эй-пи-ай.\n\nПродолжаем знакомство.",
    pronunciation,
  });
  expect(second).toEqual(first);
});
