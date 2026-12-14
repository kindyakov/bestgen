import { useSignalValue } from "@a2ui/react";
import type { ComponentContext } from "@a2ui/web_core";
import {
  applyStyleAction,
  components,
  type SurfaceAppearance,
} from "@bestgen/interactive-chat/catalog";
import { storyboardReplyText, storyboardSceneLabel } from "@bestgen/interactive-chat/storyboard";
import { choiceReplyText } from "@bestgen/interactive-chat/message";
import { voiceReplyText } from "@bestgen/interactive-chat/voice";
import { MessageSquareText, ArrowRight, Check, Send } from "lucide-react";
import { useContext, useId } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { useAnimationValues, useChoiceValues, useStoryboardValues } from "../surface/form-values";
import { SurfaceInteraction } from "../surface/surface-interaction";
import { buttonStyle } from "../surface/surface-appearance";

const icons = { send: Send, check: Check, "arrow-right": ArrowRight };

export function ReplyButton({
  label: buttonLabel,
  final,
  context,
  icon,
  appearance,
}: {
  label: string;
  final?: boolean;
  context: ComponentContext;
  icon?: keyof typeof icons;
  appearance: SurfaceAppearance;
}) {
  const {
    disabled,
    readOnly,
    labels,
    motion,
    review,
    voices,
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
  const approved = useSignalValue(model.getSignal<Record<string, boolean>>("/approved"));
  const { action } = components.Button.schema.pick({ action: true }).parse({
    action: context.componentModel.properties.action,
  });
  const label = labels.get(values.choice);
  const material = responseAssetLabel ?? assets?.find(({ value }) => value === values.asset)?.label;
  let text = choiceReplyText(action.event.userMessage, label, values, material);
  let valid = Boolean(label) || final === false;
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
  } else if (voices) {
    const selected = voices.get(values.choice);
    text = voiceReplyText(action.event.userMessage, selected?.voice, values.comment);
    valid = values.choice ? Boolean(selected?.url) : final === false;
  } else if (review) {
    try {
      text = review.replyText(action.event.userMessage, { approved });
      valid = true;
    } catch {
      text = action.event.userMessage;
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

  const Icon = icon && icons[icon];
  if (readOnly && responseAction === applyStyleAction) return null;
  return (
    <div className="grid min-w-0 justify-items-start gap-3 border-t border-edge pt-3.5">
      <div id={previewId} className="grid min-w-0 gap-1 text-[13px] leading-5 text-subtle">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <MessageSquareText size={14} className="text-focus" aria-hidden="true" />
          Поручение для Codex
        </p>
        <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
      </div>
      {!readOnly && (
        <ActionButton
          className={
            Icon ? "size-9 shrink-0 px-0!" : "w-fit max-w-full wrap-anywhere whitespace-normal!"
          }
          intent="primary"
          style={buttonStyle(appearance)}
          aria-label={icon ? buttonLabel : undefined}
          title={icon ? buttonLabel : undefined}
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
          {Icon ? (
            <Icon size={16} aria-hidden="true" />
          ) : (
            <>
              <span className="min-w-0">{buttonLabel}</span>
              <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
            </>
          )}
        </ActionButton>
      )}
    </div>
  );
}
