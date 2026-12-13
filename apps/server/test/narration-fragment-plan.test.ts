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

test("editing one paragraph keeps neighboring fragments and their pronunciation records", () => {
  const first = "Первая тема. ".repeat(36).trim();
  const second = "Переходим к API. ".repeat(30).trim();
  const third = "Заканчиваем занятие. ".repeat(25).trim();
  const text = [first, second, third].join("\n\n");
  const pronunciation = [{ word: "API", pronunciation: "эй-пи-ай" }];
  const previous = planNarrationFragments({ ...voice, text, pronunciation });
  const changed = planNarrationFragments({
    ...voice,
    text: text.replace(second, second.replaceAll("API", "HTML")),
    pronunciation,
    previous,
  });
  expect(changed.fragments.map(({ text }) => text)).toEqual([
    first,
    second.replaceAll("API", "HTML"),
    third,
  ]);
  expect(changed.fragments[0]).toEqual(previous.fragments[0]);
  expect(changed.fragments[2]).toEqual(previous.fragments[2]);
  expect(changed.fragments[1]?.id).not.toBe(previous.fragments[1]?.id);
  expect(changed.hash).not.toBe(previous.hash);
});
