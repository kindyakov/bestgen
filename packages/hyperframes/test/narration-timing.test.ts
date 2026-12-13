import { expect, test } from "bun:test";
import {
  narrationCueEvents,
  narrationCues,
  narrationTrack,
  updateElementInHtml,
  withNarration,
} from "../src/editing";

test("replacing a timed narration closes adjacent clips at the new phrase boundaries", () => {
  const source = `<main data-composition-id="main" data-start="0" data-duration="8">
    <section id="intro" data-start="0" data-duration="2" data-track-index="0"></section>
    <section id="middle" data-start="2" data-duration="2" data-track-index="0" data-bestgen-cue="middle"></section>
    <section id="outro" data-start="4" data-duration="4" data-track-index="0" data-bestgen-cue="outro"></section>
    <section id="overlay" data-start="1" data-duration="2" data-track-index="1"></section>
    <audio id="bestgen-narration" src="old.wav" data-duration="8" data-bestgen-timing="old.json"></audio>
  </main>`;
  const updated = withNarration(source, "new.wav", 9, {
    cueStarts: new Map([
      ["middle", 2.5],
      ["outro", 5],
    ]),
    file: "new.json",
  });
  expect(updated).toContain('id="intro" data-start="0" data-duration="2.5"');
  expect(updated).toContain('id="middle" data-start="2.5" data-duration="2.5"');
  expect(updated).toContain('id="outro" data-start="5" data-duration="4"');
  expect(updated).toContain('id="overlay" data-start="1" data-duration="2"');
  expect(narrationTrack(updated)?.timing).toBe("new.json");
});

test("the montage names the event whose phrase could not be located", () => {
  const source = `<main data-composition-id="main" data-start="0" data-duration="8">
    <section id="follow-up" data-start="4" data-duration="4" data-bestgen-cue="That concludes it"></section>
  </main>`;
  expect(narrationCueEvents(source)).toEqual([{ phrase: "That concludes it", event: "follow-up" }]);
  expect(() => withNarration(source, "new.wav", 9, { cueStarts: new Map() })).toThrow(
    /follow-up.*That concludes it/,
  );
});

test("a clip moved on the timeline keeps its edited position without requiring a phrase match", () => {
  const source = `<main data-composition-id="main" data-start="0" data-duration="8">
    <section id="overlay" data-start="1" data-duration="2" data-track-index="1" data-bestgen-cue="original phrase"></section>
    <audio id="bestgen-narration" src="old.wav" data-duration="8"></audio>
  </main>`;
  const edited = updateElementInHtml(source, "overlay", { startTime: 3, duration: 2 });
  expect(narrationCues(edited)).toEqual([]);
  expect(withNarration(edited, "new.wav", 9, { cueStarts: new Map() })).toContain(
    'id="overlay" data-start="3" data-duration="2"',
  );
});

test("a cue colliding with a pinned clip reports both events and the phrase", () => {
  const source = `<main data-composition-id="main" data-start="0" data-duration="8">
    <section id="fixed-title" data-start="1" data-duration="2" data-track-index="0" data-bestgen-pinned></section>
    <section id="next-scene" data-start="4" data-duration="3" data-track-index="0" data-bestgen-cue="Next scene"></section>
    <audio id="bestgen-narration" src="old.wav" data-duration="8"></audio>
  </main>`;
  expect(() =>
    withNarration(source, "new.wav", 9, { cueStarts: new Map([["Next scene", 2]]) }),
  ).toThrow(/fixed-title.*next-scene.*Next scene/);
});

test("a shorter recording cannot cut a pinned clip even when no phrase needs recognition", () => {
  const source = `<main data-composition-id="main" data-start="0" data-duration="8">
    <section id="fixed-title" data-start="5" data-duration="3" data-bestgen-cue="Last title" data-bestgen-pinned></section>
    <audio id="bestgen-narration" src="old.wav" data-duration="8"></audio>
  </main>`;
  expect(narrationCues(source)).toEqual([]);
  expect(() => withNarration(source, "new.wav", 6)).toThrow(/fixed-title.*Last title/);
});
