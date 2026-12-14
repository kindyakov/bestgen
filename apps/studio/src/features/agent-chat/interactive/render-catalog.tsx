import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import { Catalog } from "@a2ui/web_core";
import {
  catalog,
  components,
  choicePath,
  commentPath,
  maxCommentLength,
} from "@bestgen/interactive-chat/catalog";
import { voiceIdentity } from "@bestgen/interactive-chat/voice";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { Textarea } from "@ui-sdk/react/textarea";
import { useContext } from "react";
import { ReplyButton } from "./reply-button";
import { animationImplementations } from "./animation-components";
import { storyboardImplementations } from "./render-storyboard-catalog";
import { styleImplementations } from "./render-style-catalog";
import { reviewImplementations } from "./render-review-catalog";
import { SurfaceInteraction } from "./surface-interaction";
import { cardStyle } from "./surface-appearance";
import { voiceImplementations } from "./voice-components";

export { SurfaceInteraction } from "./surface-interaction";

const implementations = {
  ...animationImplementations,
  ...styleImplementations,
  ...voiceImplementations,
  ...reviewImplementations,
  ...storyboardImplementations,
  Column: createComponentImplementation(components.Column, ({ props, buildChild }) => (
    <div className="grid min-w-0 gap-4">
      {props.children.map((child) => (
        <div key={child} className="min-w-0">
          {buildChild(child)}
        </div>
      ))}
    </div>
  )),
  Card: createComponentImplementation(components.Card, ({ props, buildChild }) => (
    <div
      className="min-w-0 rounded-xl border border-edge bg-panel p-3 sm:p-4"
      style={cardStyle(props)}
    >
      {buildChild(props.child)}
    </div>
  )),
  Text: createComponentImplementation(components.Text, ({ props }) =>
    props.variant === "heading" ? (
      <h3 className="text-base leading-6 font-semibold">{props.text}</h3>
    ) : (
      <p className="whitespace-pre-wrap">{props.text}</p>
    ),
  ),
  RadioGroup: createComponentImplementation(components.RadioGroup, ({ props, context }) => {
    const { disabled, readOnly, rich, voices } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<string>(choicePath)) ?? "";
    const optionLabel = (option: (typeof props.options)[number]) => {
      const sample = voices?.get(option.value);
      return sample ? `${option.label} · ${voiceIdentity(sample.voice)}` : option.label;
    };
    return (
      <Field className="grid min-w-0 gap-2">
        <FieldLabel className="text-xs font-semibold text-subtle">{props.label}</FieldLabel>
        {readOnly ? (
          <ul className="grid gap-1">
            {props.options.map((option) => (
              <li
                key={option.value}
                className={option.value === value ? "font-semibold" : "text-subtle"}
              >
                {optionLabel(option)}
                {option.value === value && " · Выбрано"}
              </li>
            ))}
          </ul>
        ) : (
          <RadioGroup
            value={value || null}
            onValueChange={(next) => model.set(choicePath, next ?? "")}
            disabled={disabled}
            className={
              rich
                ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1.5"
                : "grid gap-1.5"
            }
          >
            {props.options.map((option) => (
              <label
                key={option.value}
                className="flex min-w-0 cursor-pointer items-start gap-2 rounded-md p-1.5 hover:bg-control-hover has-[[data-checked]]:bg-raised has-[[data-disabled]]:cursor-default"
              >
                <Radio
                  value={option.value}
                  disabled={Boolean(voices && !voices.get(option.value)?.url)}
                  className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:border-focus"
                >
                  <RadioIndicator className="size-2 rounded-full bg-focus" />
                </Radio>
                <span className="min-w-0 wrap-anywhere">{optionLabel(option)}</span>
              </label>
            ))}
          </RadioGroup>
        )}
      </Field>
    );
  }),
  TextArea: createComponentImplementation(components.TextArea, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<string>(commentPath)) ?? "";
    return (
      <Field className="grid min-w-0 gap-2">
        <FieldLabel className="text-xs font-semibold text-subtle">{props.label}</FieldLabel>
        {readOnly ? (
          <p className="whitespace-pre-wrap">{value || "Без комментария"}</p>
        ) : (
          <Textarea
            className="w-full min-w-0 resize-y rounded-md border border-subtle bg-raised px-2.5 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            rows={2}
            maxLength={maxCommentLength}
            value={value}
            onValueChange={(next) => model.set(commentPath, next)}
            disabled={disabled}
          />
        )}
      </Field>
    );
  }),
  Button: createComponentImplementation(components.Button, ({ props, context }) => (
    <ReplyButton label={props.label} final={props.final} context={context} appearance={props} />
  )),
  IconButton: createComponentImplementation(components.IconButton, ({ props, context }) => (
    <ReplyButton
      label={props.label}
      final={props.final}
      context={context}
      icon={props.icon}
      appearance={props}
    />
  )),
} satisfies Record<keyof typeof components, ReturnType<typeof createComponentImplementation>>;

export const renderCatalog = new Catalog(
  catalog.id,
  catalog.protocolVersion,
  Object.values(implementations),
  [],
);
