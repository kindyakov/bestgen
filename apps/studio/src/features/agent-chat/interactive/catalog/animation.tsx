import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import {
  animationFields,
  directionPath,
  durationPath,
  smoothPath,
  type AnimationValues,
} from "@bestgen/interactive-chat/animation";
import {
  NumberInput,
  NumberInputGroup,
  NumberInputControl,
  NumberInputIncrement,
  NumberInputDecrement,
} from "@ui-sdk/react/number-input";
import { Minus, Plus } from "lucide-react";
import { useContext } from "react";
import { RangeControl, ToggleControl, fieldLabel } from "../surface/controls";
import { StudioSelect } from "@/shared/ui/studio-select";
import { MovementPreview } from "../media/movement-preview";
import { useAnimationValues } from "../surface/form-values";
import { SurfaceInteraction } from "../surface/surface-interaction";

const fieldClass = "grid min-w-0 content-start gap-1.5 " + fieldLabel;

export const animationImplementations = {
  Row: createComponentImplementation(animationFields.Row, ({ props, context, buildChild }) => {
    const values = useAnimationValues(context.dataContext.dataModel);
    return (
      <div className="grid min-w-0 gap-3">
        {props.motionScene && values && <MovementPreview scene={props.motionScene} {...values} />}
        <div className="flex min-w-0 flex-wrap gap-4">
          {props.children.map((child) => (
            <div key={child} className="min-w-0 flex-1 basis-32">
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
          <RangeControl
            label={props.label}
            min={props.min}
            max={props.max}
            step={props.step}
            value={value}
            onChange={(next) => model.set(durationPath, next)}
            disabled={disabled}
          />
        )}
      </div>
    );
  }),
  NumberField: createComponentImplementation(animationFields.NumberField, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<number>(durationPath)) ?? props.min;

    return (
      <div className={fieldClass}>
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-ink">{value}</span>
        ) : (
          <NumberInput
            min={props.min}
            max={props.max}
            step={props.step}
            value={value}
            disabled={disabled}
            onValueChange={(next, details) => {
              if (next === null || next < props.min || next > props.max) details.cancel();
              else model.set(durationPath, next);
            }}
          >
            <NumberInputGroup className="flex h-9 min-w-0 items-center rounded-lg border border-edge bg-canvas text-ink focus-within:border-focus">
              <NumberInputDecrement
                aria-label={"Уменьшить: " + props.label}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-subtle hover:bg-control-hover disabled:opacity-40"
              >
                <Minus size={14} />
              </NumberInputDecrement>
              <NumberInputControl
                aria-label={props.label}
                className="w-0 min-w-0 flex-1 border-0 bg-transparent p-0 text-center text-sm tabular-nums outline-none"
              />
              <NumberInputIncrement
                aria-label={"Увеличить: " + props.label}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-subtle hover:bg-control-hover disabled:opacity-40"
              >
                <Plus size={14} />
              </NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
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
            className="w-full min-w-0 bg-canvas!"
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
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-edge bg-canvas px-3 py-2 text-[13px] font-medium">
        <span>{props.label}</span>
        {readOnly ? (
          <span className="text-subtle">{value ? "Включено" : "Выключено"}</span>
        ) : (
          <ToggleControl
            label={props.label}
            value={value}
            disabled={disabled}
            onChange={(next) => model.set(smoothPath, next)}
          />
        )}
      </div>
    );
  }),
};
