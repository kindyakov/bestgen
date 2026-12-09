import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { formatTime } from "@bestgen/hyperframes/timeline";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Pause, Play } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";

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
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-edge px-3 py-2 sm:px-4">
      <Tooltip delay={250}>
        <TooltipTrigger
          render={
            <ActionButton
              intent="quiet"
              onClick={onToggle}
              aria-label={paused ? "Воспроизвести" : "Пауза"}

              className="size-9 bg-raised px-0"
            >
              <PlaybackIcon aria-hidden="true" className="size-4 shrink-0" />
            </ActionButton>
          }
        />
        <TooltipContent
          side="top"
          sideOffset={8}
          className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
        >
          {paused ? "Воспроизвести" : "Пауза"}
        </TooltipContent>
      </Tooltip>
      <p
        className="whitespace-nowrap font-mono text-xs tabular-nums"
        aria-label="Текущее время и длительность"
      >
        {formatTime(time)} <span className="text-subtle">/ {formatTime(duration)}</span>
      </p>
      <Slider
        className="min-w-24 flex-1"
        value={time}
        max={duration}
        step={0.1}
        onValueChange={onSeek}
      >
        <SliderControl className="flex h-8 items-center">
          <SliderTrack className="relative h-1 w-full rounded-full bg-edge">
            <SliderIndicator className="h-full rounded-full bg-focus" />
            <SliderThumb
              aria-label="Перемотка"
              aria-valuetext={formatTime(time)}
              className="size-4 rounded-full border-2 border-panel bg-focus focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  );
}
