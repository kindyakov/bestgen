export function seconds(value: number) {
  return Number(value.toFixed(6));
}

type Interval = { startTime: number; duration: number };
export function isFullSpan(clip: Interval, scene: Interval) {
  return (
    seconds(clip.startTime) === seconds(scene.startTime) &&
    seconds(clip.duration) === seconds(scene.duration)
  );
}

export function relativeStart(start: number, parentStart: number, placed: number, scale = 1) {
  return seconds(placed + seconds(start - parentStart) * scale);
}

// Below 2^32 seconds JS doubles can distinguish consecutive microseconds.
export const maxTimelineSeconds = 2 ** 32 - 1;
export function checkInterval(start: number, length: number) {
  const end = seconds(start + length);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(length) ||
    start < 0 ||
    length <= 0 ||
    end <= start ||
    end > maxTimelineSeconds
  )
    throw new Error("Недопустимые границы времени сцены.");
}

export type Clock = { start: number; end: number; placed: number; until: number };

export function sceneClock(scene: Interval, placed: number, duration: number): Clock {
  return {
    start: scene.startTime,
    end: seconds(scene.startTime + scene.duration),
    placed,
    until: seconds(placed + duration),
  };
}

// A layer spanning its entire scene follows both cuts. Partial layers retain their own duration.
export function layerTiming(layer: Interval, clock: Clock, scale = 1) {
  const startTime = relativeStart(layer.startTime, clock.start, clock.placed, scale);
  const full = isFullSpan(layer, {
    startTime: clock.start,
    duration: seconds(clock.end - clock.start),
  });
  return {
    startTime,
    duration: full ? seconds(clock.until - clock.placed) : seconds(layer.duration * scale),
  };
}
