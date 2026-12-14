import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import { Catalog } from "@a2ui/web_core";
import {
  catalog,
  applyStyleAction,
  components,
  choicePath,
  commentPath,
  maxCommentLength,
} from "@bestgen/interactive-chat/catalog";
import { storyboardReplyText, storyboardSceneLabel } from "@bestgen/interactive-chat/storyboard";
import { choiceReplyText } from "@bestgen/interactive-chat/message";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { Textarea } from "@ui-sdk/react/textarea";
import { useContext, useId } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { animationImplementations, useAnimationValues } from "./animation-components";
import { storyboardImplementations, useStoryboardValues } from "./render-storyboard-catalog";
import { styleImplementations } from "./render-style-catalog";
import { SurfaceInteraction, useChoiceValues } from "./surface-interaction";

export { SurfaceInteraction } from "./surface-interaction";

const implementations = {
  ...animationImplementations,
  ...styleImplementations,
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
    <div className="min-w-0 rounded-xl border border-edge bg-panel p-3 sm:p-4">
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
    const { disabled, readOnly, rich } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<string>(choicePath)) ?? "";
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
                {option.label}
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
                  className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:border-focus"
                >
                  <RadioIndicator className="size-2 rounded-full bg-focus" />
                </Radio>
                <span className="min-w-0 wrap-anywhere">{option.label}</span>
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
  Button: createComponentImplementation(components.Button, ({ props, context }) => {
    const {
      disabled,
      readOnly,
      labels,
      motion,
      scenes,
      assets,
      selectedAssetImage,
      responseAssetLabel,
      responseAction,
    } = useContext(SurfaceInteraction);
    const previewId = useId();
    const model = context.dataContext.dataModel;
    const values = useChoiceValues(model);
    const animation = useAnimationValues(model);
    const storyboard = useStoryboardValues(model);
    const { action } = components.Button.schema.pick({ action: true }).parse({
      action: context.componentModel.properties.action,
    });
    const label = labels.get(values.choice);
    const material =
      responseAssetLabel ?? assets?.find(({ value }) => value === values.asset)?.label;
    let text = choiceReplyText(action.event.userMessage, label, values, material);
    let valid = Boolean(label) || props.final === false;
    if (scenes) {
      const target = scenes.find(({ id }) => id === storyboard.sceneId);
      try {
        text = storyboardReplyText(action.event.userMessage, scenes, storyboard);
        valid = true;
      } catch {
        text = [
          action.event.userMessage,
          target && `Сцена: ${storyboardSceneLabel(target)} (${target.id})`,
        ]
          .filter(Boolean)
          .join("\n");
        valid = false;
      }
    } else if (motion) {
      try {
        text = motion.replyText(action.event.userMessage, animation);
        valid = true;
      } catch {
        text = "Проверьте параметры анимации.";
        valid = false;
      }
    }

    if (readOnly && responseAction === applyStyleAction) return null;
    return (
      <div className="grid min-w-0 gap-2.5 border-t border-edge pt-3">
        <div id={previewId} className="min-w-0 text-xs leading-5 text-subtle">
          <p className="font-semibold text-ink">Поручение для Codex</p>
          <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
        </div>
        {!readOnly && (
          <ActionButton
            className="w-fit max-w-full wrap-anywhere whitespace-normal"
            intent="primary"
            aria-describedby={previewId}
            data-agent-confirm={text}
            disabled={disabled || !valid || Boolean(values.asset && !selectedAssetImage)}
            onClick={() =>
              context.dataContext.surface?.dispatchAction(
                context.dataContext.resolveAction(
                  { event: { ...action.event, userMessage: text } },
                  { userActivation: true },
                ),
                context.componentModel.id,
              )
            }
          >
            {props.label}
          </ActionButton>
        )}
      </div>
    );
  }),
} satisfies Record<keyof typeof components, ReturnType<typeof createComponentImplementation>>;

export const renderCatalog = new Catalog(
  catalog.id,
  catalog.protocolVersion,
  Object.values(implementations),
  [],
);
