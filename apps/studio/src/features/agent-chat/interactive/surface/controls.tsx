import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
  ColorPicker,
  ColorPickerInput,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker";
import { hexPattern } from "@bestgen/interactive-chat/catalog";

export const fieldLabel = "text-xs font-semibold leading-5 text-subtle";
export const textControl =
  "w-full min-w-0 rounded-lg border border-edge bg-canvas px-3 py-2 text-sm font-normal text-ink transition-colors hover:border-subtle/60 focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-focus/20 disabled:opacity-50";
export const choiceRow =
  "flex min-w-0 items-start gap-2.5 rounded-lg border border-edge bg-canvas px-3 py-2.5 text-[13px] leading-5 transition-colors hover:border-subtle/60 cursor-pointer has-[[data-checked]]:border-focus/60 has-[[data-checked]]:bg-focus/10 has-[[data-disabled]]:opacity-55 has-[[data-disabled]]:cursor-default";

type Control<T> = { label: string; value: T; onChange: (value: T) => void; disabled?: boolean };

export function RangeControl({
  label,
  value,
  min,
  max,
  step,
  onChange,
  disabled,
}: Control<number> & { min: number; max: number; step: number }) {
  return (
    <Slider
      className="min-w-0 flex-1"
      min={min}
      max={max}
      step={step}
      value={value}
      onValueChange={onChange}
      disabled={disabled}
    >
      <SliderControl className="flex h-9 min-w-0 cursor-pointer items-center px-2 data-disabled:opacity-50">
        <SliderTrack className="relative h-1.5 w-full min-w-0 rounded-full bg-control-hover">
          <SliderIndicator className="h-full rounded-full bg-focus" />
          <SliderThumb
            aria-label={label}
            className="grid size-4 rounded-full border-2 border-panel bg-focus shadow-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus"
          />
        </SliderTrack>
      </SliderControl>
    </Slider>
  );
}
export function ToggleControl({ label, value, onChange, disabled }: Control<boolean>) {
  return (
    <Switch
      aria-label={label}
      checked={value}
      disabled={disabled}
      onCheckedChange={onChange}
      className="inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-edge bg-control-hover p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:border-focus data-checked:bg-focus data-disabled:opacity-50"
    >
      <SwitchThumb className="size-4.5 rounded-full bg-ink shadow-sm motion-safe:transition-transform data-checked:translate-x-5 data-checked:bg-panel" />
    </Switch>
  );
}
export function ColorControl({
  label,
  value,
  onChange,
  disabled,
  readOnly,
}: Control<string> & { readOnly?: boolean }) {
  return (
    <ColorPicker
      aria-label={label}
      value={value}
      space="srgb"
      format="hex"
      disabled={disabled}
      readOnly={readOnly}
      onValueChange={(next, details) => {
        if (hexPattern.test(next)) onChange(next);
        else details.cancel();
      }}
      className="grid w-full min-w-0 grid-cols-1 gap-2.5"
    >
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-edge bg-canvas px-2.5 py-2 focus-within:border-focus">
        <ColorPickerSwatch className="size-5 shrink-0 rounded-md border border-edge bg-(--color-picker-color)" />
        <ColorPickerInput
          aria-label={label + ", HEX"}
          className="h-auto! w-0! min-w-0! flex-1 rounded-none! border-0! bg-transparent p-0! font-mono shadow-none! text-[13px] uppercase outline-none"
        />
      </div>
      {!readOnly && (
        <ColorPickerSwatches aria-label="Палитра" className="flex flex-wrap gap-2">
          {["#BEF82E", "#54CFB2", "#4A80FF", "#5949AD", "#EB7395", "#FFAE51"].map((color) => (
            <ColorPickerSwatchItem
              key={color}
              value={color}
              aria-label={color}
              style={{ backgroundColor: color }}
              className="size-5 cursor-pointer rounded-full border border-edge outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus data-selected:outline-2 data-selected:outline-ink"
            />
          ))}
        </ColorPickerSwatches>
      )}
    </ColorPicker>
  );
}
