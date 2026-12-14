export type LessonAction = { at: number; action: string; value?: string; instant?: boolean };
export type LessonSlide = { start: number; duration: number };

// Embedded in the self-contained template as well as used by the snapshot compiler.
// Keep this function closed over its arguments only.
export function lessonClock(
  actions: LessonAction[],
  slides: LessonSlide[],
  speakers: string[],
  rates: number[] = [],
) {
  // A silent template can demonstrate both voices before audio is attached.
  const choices = speakers.length ? speakers : ["female", "male"];
  function gender(voice: string) {
    if (["male", "Мужской"].includes(voice)) return "male";
    if (["female", "Женский"].includes(voice)) return "female";
    return "";
  }
  const appearance = (voice: string) => (gender(voice) === "male" ? "blue" : "pink");
  const slowest = 0.1 / Math.min(1, ...rates);
  const fastest = 10 / Math.max(1, ...rates);
  const segments = [
    {
      at: 0,
      position: 0,
      elapsed: 0,
      paused: false,
      playing: true,
      speed: 1,
      volume: 1,
      speaker: choices[0]!,
      skinOverride: "auto",
      skin: appearance(choices[0]!),
      previousSkin: appearance(choices[0]!),
      turnAt: -Infinity,
    },
  ];
  function sample(t: number) {
    let lo = 0,
      hi = segments.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (segments[mid]!.at <= t) lo = mid;
      else hi = mid;
    }
    const s = segments[lo]!;
    const dt = s.paused ? 0 : Math.max(0, t - s.at);
    const last = slides.at(-1);
    const position = Math.min(
      last ? last.start + last.duration - 1e-6 : Infinity,
      s.position + (s.playing ? dt * s.speed : 0),
    );
    const slide = Math.max(
      0,
      slides.findLastIndex((x) => x.start <= position),
    );
    return { ...s, at: t, position, elapsed: s.elapsed + dt, slide };
  }
  for (const { at, action, value = "", instant = false } of actions) {
    if (!Number.isFinite(at) || at < 0) continue;
    const { slide, ...next } = sample(at);
    switch (action) {
      case "pause":
        next.paused = true;
        break;
      case "resume":
      case "close":
        if (!next.paused) continue;
        next.paused = false;
        break;
      case "play":
        next.playing = value === "" ? !next.playing : value === "on" || value === "true";
        break;
      case "replay":
        next.position = slides[slide]?.start ?? 0;
        next.playing = true;
        break;
      case "slide":
      case "next":
      case "back": {
        if (action === "slide" && value === "auto") {
          next.position = next.elapsed;
          break;
        }
        const index =
          action === "slide"
            ? Number(value) - 1
            : action === "back"
              ? Math.max(0, slide - 1)
              : slide + 1;
        if (!slides[index]) continue;
        next.position = slides[index].start;
        break;
      }
      case "speed": {
        const rates = [1, 1.25, 1.5, 2, 0.75];
        const rate =
          value === "" ? rates[(rates.indexOf(next.speed) + 1) % rates.length]! : Number(value);
        if (!Number.isFinite(rate) || rate <= 0) continue;
        next.speed = Math.max(slowest, Math.min(fastest, rate));
        break;
      }
      case "volume": {
        const percent = value === "" ? (Math.round(next.volume * 100) + 10) % 110 : Number(value);
        if (!Number.isFinite(percent)) continue;
        next.volume = Math.max(0, Math.min(1, percent / 100));
        break;
      }
      case "skin":
        if (!["pink", "blue", "auto"].includes(value)) continue;
        next.skinOverride = value;
        break;
      case "speaker": {
        const voice = value
          ? choices.find((v) => v === value || (gender(v) && gender(v) === gender(value)))
          : choices[(choices.indexOf(next.speaker) + 1) % choices.length];
        if (!voice || voice === next.speaker) continue;
        next.speaker = voice;
        break;
      }
      default:
        continue;
    }
    const skin = next.skinOverride === "auto" ? appearance(next.speaker) : next.skinOverride;
    if (skin !== next.skin) {
      const previous = next.elapsed - next.turnAt < 0.33 ? next.previousSkin : next.skin;
      next.previousSkin = previous;
      next.skin = skin;
      next.turnAt =
        instant || at === 0 || next.paused || previous === skin ? -Infinity : next.elapsed;
    }
    segments.push(next);
  }
  return { segments, sample };
}
