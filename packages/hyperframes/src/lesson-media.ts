import { parse, serializeOuter } from "parse5";
import { readMediaOffsetSeconds, readPlaybackRate } from "@hyperframes/parsers";
import { attribute, applyHtmlChanges, htmlElements, type Element } from "./html-source";
import { hasLessonPlayer, disabledInLesson, lessonEvent } from "./lesson-events";
import { lessonClock } from "./lesson-clock";

// HyperFrames mixes sound from authored audio tags offline. Only the private
// snapshot gets split tags. Keep the original media coordinates for seeking.
export function compileLessonMedia(html: string) {
  if (!hasLessonPlayer(html)) return html;
  const nodes = [...htmlElements(parse(html, { sourceCodeLocationInfo: true }))].filter(
    (e) => !disabledInLesson(e),
  );
  const actions = [],
    slides = [],
    tracks = [];
  let duration = 0;
  for (const el of nodes) {
    const get = (name: string) => attribute(el, name);
    const start = Number(get("data-start") ?? 0),
      length = Number(get("data-duration"));
    if (get("data-composition-id") && !duration) duration = length;
    if (lessonEvent(el) && get("data-start") !== undefined && get("data-lesson-action"))
      actions.push({ at: start, action: get("data-lesson-action")!, value: get("data-value") });
    if (get("class")?.split(/\s+/).includes("lesson-slide"))
      slides.push({ start, duration: length });
    if (
      el.tagName !== "audio" ||
      !get("src") ||
      !(length > 0) ||
      get("data-lesson-part") !== undefined
    )
      continue;
    const read = (name: string) => get(name) ?? null;
    tracks.push({
      el,
      start,
      duration: length,
      rate: readPlaybackRate(read),
      offset: readMediaOffsetSeconds(read),
      volume: Number(get("data-volume") ?? 1),
      speaker: get("data-lesson-speaker") ?? "",
    });
  }
  if (!tracks.length || !duration) return html;
  const speakers = [...new Set(tracks.map((t) => t.speaker).filter(Boolean))];
  const { segments } = lessonClock(
    actions
      .filter((e) => e.action !== "skin" && (e.action !== "speaker" || speakers.length > 1))
      .sort((a, b) => a.at - b.at),
    slides.sort((a, b) => a.start - b.start),
    speakers,
    tracks.map((t) => t.rate),
  );
  const changes = [];
  for (const { el, ...track } of tracks) {
    const location = el.sourceCodeLocation!;
    const parts: string[] = [];
    function append(start: number, length: number, offset: number, rate: number, volume: number) {
      const attrs = Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
      if (parts.length) {
        for (const key of [
          "id",
          "data-hf-id",
          "data-bestgen-levels",
          "data-bestgen-words",
          "data-bestgen-recording",
          "data-bestgen-timing",
        ])
          delete attrs[key];
      } else attrs["data-lesson-media"] = JSON.stringify(track);
      delete attrs["data-media-start"];
      delete attrs["data-end"];
      Object.assign(attrs, {
        "data-start": start,
        "data-duration": length,
        "data-volume": volume,
        "data-playback-rate": rate,
        "data-playback-start": offset,
        "data-lesson-part": parts.length,
      });
      const part: Element = {
        ...el,
        attrs: Object.entries(attrs).map(([name, value]) => ({ name, value: String(value) })),
      };
      parts.push(serializeOuter(part));
    }
    for (const [i, s] of segments.entries()) {
      if (s.paused || !s.playing || !s.volume || (track.speaker && track.speaker !== s.speaker))
        continue;
      const end = Math.min(duration, segments[i + 1]?.at ?? duration);
      const start = s.at + Math.max(0, track.start - s.position) / s.speed;
      const until = Math.min(end, s.at + (track.start + track.duration - s.position) / s.speed);
      if (until - start < 1e-6) continue;
      const offset = track.offset + Math.max(0, s.position - track.start) * track.rate;
      append(
        start,
        until - start,
        offset,
        readPlaybackRate(() => String(track.rate * s.speed)),
        s.volume * track.volume,
      );
    }
    if (!parts.length) append(0, Math.min(duration, track.duration), track.offset, track.rate, 0);
    changes.push({ start: location.startOffset, end: location.endOffset, text: parts.join("\n") });
  }
  return applyHtmlChanges(html, changes);
}
