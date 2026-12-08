import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Pause, Play } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";

export function timecode(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

export function PlaybackControls({
  time,
  duration,
  paused,
  onToggle,
  onSeek,
}: {
  time: number;
  duration: number;
  paused: boolean;
  onToggle: () => void;
  onSeek: (seconds: number) => void;
}) {
  const PlaybackIcon = paused ? Play : Pause;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
      <ActionButton intent="primary" onClick={onToggle} className="min-w-36">
        <PlaybackIcon aria-hidden="true" className="size-4 shrink-0" />
        {paused ? "Воспроизвести" : "Пауза"}
      </ActionButton>
      <p
        className="whitespace-nowrap font-mono text-sm tabular-nums"
        aria-label="Текущее время и длительность"
      >
        {timecode(time)} <span className="text-subtle">/ {timecode(duration)}</span>
      </p>
      <Slider
        className="min-w-36 flex-1"
        value={time}
        max={duration}
        step={0.1}
        onValueChange={onSeek}
      >
        <SliderControl className="flex h-8 items-center">
          <SliderTrack className="relative h-1.5 w-full rounded-full bg-edge">
            <SliderIndicator className="h-full rounded-full bg-focus" />
            <SliderThumb
              aria-label="Перемотка"
              aria-valuetext={timecode(time)}
              className="size-4 rounded-full border-2 border-panel bg-focus focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  );
}
