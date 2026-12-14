import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import type { DataModel } from "@a2ui/web_core";
import {
  animationFields,
  directionPath,
  durationPath,
  smoothPath,
  type AnimationValues,
} from "@bestgen/interactive-chat/animation";
import { Input } from "@ui-sdk/react/input";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { useContext, useState } from "react";
import { StudioSelect } from "@/shared/ui/studio-select";
import { MovementPreview } from "./movement-preview";
import { SurfaceInteraction } from "./surface-interaction";

export function useAnimationValues(model: DataModel) {
  const duration = useSignalValue(model.getSignal<number>(durationPath));
  const direction = useSignalValue(model.getSignal<AnimationValues["direction"]>(directionPath));
  const smooth = useSignalValue(model.getSignal<boolean>(smoothPath));
  if (typeof duration === "number" && direction && typeof smooth === "boolean")
    return { duration, direction, smooth };
}

const fieldClass = "grid min-w-0 content-start gap-1.5 text-xs font-medium text-subtle";

export const animationImplementations = {
  Row: createComponentImplementation(animationFields.Row, ({ props, context, buildChild }) => {
    const values = useAnimationValues(context.dataContext.dataModel);
    return (
      <div className="grid min-w-0 gap-3">
        {props.motionScene && values && <MovementPreview scene={props.motionScene} {...values} />}
        <div className="flex min-w-0 flex-wrap gap-3">
          {props.children.map((child) => (
            <div key={child} className="min-w-0 flex-1 basis-28">
              {buildChild(child)}
            </div>
          ))}
        </div>
      </div>
    );
  }),
  Slider: createComponentImplementation(animationFields.Slider, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<number>(durationPath)) ?? props.min;
    return (
      <div className={fieldClass}>
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-ink">{value} с</span>
        ) : (
          <Slider
            min={props.min}
            max={props.max}
            step={props.step}
            value={value}
            onValueChange={(next) => model.set(durationPath, next)}
            disabled={disabled}
          >
            <SliderControl className="flex h-9 items-center px-1.5">
              <SliderTrack className="relative h-1.5 w-full rounded-full bg-control-hover">
                <SliderIndicator className="h-full rounded-full bg-focus" />
                <SliderThumb
                  aria-label={props.label}
                  className="grid size-4 rounded-full border border-focus bg-panel focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus"
                />
              </SliderTrack>
            </SliderControl>
          </Slider>
        )}
      </div>
    );
  }),
  NumberField: createComponentImplementation(animationFields.NumberField, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<number>(durationPath)) ?? props.min;
    const [draft, setDraft] = useState<string>();
    return (
      <div className={fieldClass}>
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-ink">{value}</span>
        ) : (
          <Input
            type="number"
            aria-label={props.label}
            min={props.min}
            max={props.max}
            step={props.step}
            value={draft ?? String(value)}
            disabled={disabled}
            required
            className="h-9 w-full min-w-0 rounded-md border border-edge bg-raised px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-focus invalid:border-danger"
            onChange={(event) => {
              const { value, valueAsNumber, validity } = event.currentTarget;
              setDraft(value);
              if (validity.valid) model.set(durationPath, valueAsNumber);
            }}
            onBlur={() => setDraft(undefined)}
          />
        )}
      </div>
    );
  }),
  Select: createComponentImplementation(animationFields.Select, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value =
      useSignalValue(model.getSignal<AnimationValues["direction"]>(directionPath)) ??
      props.options[0]!.value;
    return (
      <div className={fieldClass}>
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-ink">
            {props.options.find((option) => option.value === value)?.label}
          </span>
        ) : (
          <StudioSelect
            label={props.label}
            value={value}
            options={props.options}
            disabled={disabled}
            onChange={(next) => model.set(directionPath, next)}
            className="w-fit"
          />
        )}
      </div>
    );
  }),
  Switch: createComponentImplementation(animationFields.Switch, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<boolean>(smoothPath)) ?? false;
    return (
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-subtle">{value ? "Включено" : "Выключено"}</span>
        ) : (
          <Switch
            aria-label={props.label}
            checked={value}
            disabled={disabled}
            onCheckedChange={(next) => model.set(smoothPath, next)}
            className="inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-subtle bg-raised p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:border-focus data-checked:bg-focus/60"
          >
            <SwitchThumb className="size-4 rounded-full border border-subtle bg-panel data-checked:translate-x-5" />
          </Switch>
        )}
      </div>
    );
  }),
};
