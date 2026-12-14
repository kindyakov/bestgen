import { test, expect } from "bun:test";
import { parse } from "parse5";
import { attribute, htmlElements } from "../src/html-source";
import {
  lessonClock,
  compileLessonMedia,
  narrationCueEvents,
  parseEditableTimeline,
  withLessonWords,
} from "../src/editing";

const slides = [
  { start: 0, duration: 3 },
  { start: 3, duration: 3 },
];
const player =
  '<script data-bestgen-mascot></script><main data-composition-id="main" data-start="0" data-duration="6">' +
  slides
    .map(
      ({ start }) =>
        `<section class="clip lesson-slide" data-bestgen-scene="Step" data-start="${start}" data-track-index="0" data-duration="3"></section>`,
    )
    .join("");
const track =
  '<audio id="a" data-track-index="2" data-start="0" data-duration="6" src="line.wav" data-playback-rate="0" data-playback-start="-1" data-media-start="0.5"></audio>';
function audio(html: string) {
  return [...htmlElements(parse(html))]
    .filter((e) => e.tagName === "audio")
    .map((e) =>
      ["start", "duration", "playback-start", "playback-rate", "volume"].map((k) =>
        Number(attribute(e, "data-" + k)),
      ),
    );
}
test("a paused lesson freezes across cuts, then resumes from the same word at the selected speed", () => {
  const clock = lessonClock(
    [
      { at: 2, action: "pause" },
      { at: 4, action: "resume" },
      { at: 4, action: "speed", value: "2" },
      { at: 5, action: "back" },
    ],
    slides,
    [],
  );
  expect(clock.sample(3.9)).toMatchObject({ position: 2, elapsed: 2, slide: 0, paused: true });
  expect(clock.sample(4.5)).toMatchObject({ position: 3, elapsed: 2.5, slide: 1 });
  expect(clock.sample(5.5)).toMatchObject({ position: 1, elapsed: 3.5, slide: 0 });
  expect(clock.sample(3)).toMatchObject({ position: 2, slide: 0 });
});
test("snapshot cuts audio for pause, jump, mute and speed using normalized offsets", () => {
  const html =
    player +
    track +
    [
      [1, "pause"],
      [2, "resume"],
      [2, "next"],
      [2, "speed", "2"],
      [3, "volume", "0"],
    ]
      .map(
        ([at, action, value]) =>
          `<div hidden data-start="${at}" data-lesson-action="${action}" data-value="${value ?? ""}"></div>`,
      )
      .join("") +
    "</main>";
  const compiled = compileLessonMedia(html);
  expect(audio(compiled)).toEqual([
    [0, 1, 0.5, 1, 1],
    [2, 1, 3.5, 2, 1],
  ]);
  expect(compileLessonMedia(compiled)).toEqual(compiled);
});
test("switching voices selects only the matching track at the same position", () => {
  const html =
    player +
    track.replace('id="a"', 'data-lesson-speaker="A"') +
    track.replace('id="a"', 'data-lesson-speaker="B"') +
    '<div hidden data-lesson-action="speaker" data-start="2" data-value="B"></div></main>';
  expect(audio(compileLessonMedia(html))).toEqual([
    [0, 2, 0.5, 1, 1],
    [2, 4, 2.5, 1, 1],
  ]);
});
test("invalid actions and timestamps are scoped to the lesson template", () => {
  const html = player + '<button data-lesson-action="retry">retry</button></main>';
  const ordinary = html.slice(html.indexOf("<main"));
  expect(narrationCueEvents(ordinary)).toEqual([]);
  expect(parseEditableTimeline(ordinary).elements.length).toBe(2);
  expect(compileLessonMedia(ordinary)).toBe(ordinary);
  expect(() => compileLessonMedia(html)).toThrow("retry");
  expect(() =>
    compileLessonMedia(
      html.replace("retry", "chat").replace("<button ", '<button data-start="oops" '),
    ),
  ).toThrow("data-start");
});
test("clip subtitles escape markup and are updated without changing other tags", () => {
  const html = player + track + "</main>";
  const words = new Map([["line.wav", [{ word: '<b>"&', start: 0, end: 1 }]]]);
  const result = withLessonWords(html, words);
  expect(withLessonWords(result, words)).toBe(result);
  const element = [...htmlElements(parse(result))].find((e) => e.tagName === "audio")!;
  expect(JSON.parse(attribute(element, "data-bestgen-words")!)).toEqual([[0, 1, '<b>"&']]);
});

test("voice turns follow lesson time and independent skin changes leave audio intact", () => {
  const clock = lessonClock(
    [
      { at: 1, action: "speaker", value: "male" },
      { at: 2, action: "skin", value: "pink" },
      { at: 3, action: "skin", value: "auto" },
    ],
    slides,
    ["female", "male"],
  );
  expect(clock.sample(3.5)).toMatchObject({ speaker: "male", skin: "blue", turnAt: 3 });
  expect(clock.sample(2.5)).toMatchObject({ speaker: "male", skin: "pink" });
  expect(clock.sample(1.2)).toMatchObject({
    speaker: "male",
    skin: "blue",
    previousSkin: "pink",
    turnAt: 1,
  });
  expect(clock.sample(0.5)).toMatchObject({ speaker: "female", skin: "pink" });
  expect(
    audio(
      compileLessonMedia(
        player +
          track +
          '<div hidden data-lesson-action="skin" data-start="2" data-value="blue"></div></main>',
      ),
    ),
  ).toHaveLength(1);
});
