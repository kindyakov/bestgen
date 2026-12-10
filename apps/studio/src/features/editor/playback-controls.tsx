import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { formatTime } from "@bestgen/hyperframes/timeline";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";

export function PlaybackControls({
  time,
  duration,
  paused,
  volume,
  muted,
  onToggle,
  onSeek,
  onVolume,
  onMute,
}: {
  time: number;
  duration: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  onToggle: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (volume: number) => void;
  onMute: () => void;
}) {
  const PlaybackIcon = paused ? Play : Pause;
  const silent = muted || volume === 0;
  const VolumeIcon = silent ? VolumeX : Volume2;
  const muteLabel = silent ? "Включить звук" : "Выключить звук";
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
      <Popover>
        <PopoverTrigger
          aria-label="Звук предпросмотра"
          title="Звук предпросмотра"
          render={
            <ActionButton
              intent="quiet"
              className="size-9 shrink-0 px-0 text-subtle data-open:bg-raised data-open:text-ink"
            />
          }
        >
          <VolumeIcon aria-hidden="true" className="size-4" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          initialFocus="content"
          className="z-50 w-48 rounded-lg border border-edge bg-panel p-2 text-ink shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 px-1 text-xs">
            <PopoverTitle className="font-medium">Громкость</PopoverTitle>
            <span className="font-mono tabular-nums text-subtle">{volume}%</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <ActionButton
              intent="quiet"
              onClick={onMute}
              aria-label={muteLabel}
              title={muteLabel}
              className="size-8 min-h-8 shrink-0 px-0"
            >
              <VolumeIcon aria-hidden="true" className="size-4" />
            </ActionButton>
            <Slider
              className="min-w-0 flex-1 pe-1"
              value={volume}
              max={100}
              onValueChange={onVolume}
            >
              <SliderControl className="flex h-8 items-center">
                <SliderTrack className="relative h-1 w-full rounded-full bg-edge">
                  <SliderIndicator className="h-full rounded-full bg-focus" />
                  <SliderThumb
                    aria-label="Громкость предпросмотра"
                    aria-valuetext={`${volume}%`}
                    className="size-3 rounded-full border border-panel bg-focus focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  />
                </SliderTrack>
              </SliderControl>
            </Slider>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
