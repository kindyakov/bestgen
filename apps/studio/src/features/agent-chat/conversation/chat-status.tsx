import { createPortal } from "react-dom";
import type { Chat } from "../connection/chat-poll";
import type { useChatOptions } from "./use-chat-options";

function statusLabel(chat: Chat | undefined, offline: boolean, compacting: boolean) {
  if (offline) return "Восстанавливаем связь";
  if (!chat) return "Подключаемся";
  if (!chat.available) return "Агент недоступен";
  if (chat.question) return "Нужен ответ";
  if (chat.permission) return "Нужно разрешение";
  if (!chat.running) return "Готов к работе";
  return compacting ? "Сжимаем контекст Codex…" : "Агент работает";
}

export function chatStatus(chat: Chat | undefined, offline: boolean, compacting: boolean) {
  const label = statusLabel(chat, offline, compacting);
  const color = offline
    ? "bg-[var(--connection-accent)] motion-safe:animate-pulse"
    : chat?.running
      ? "bg-focus motion-safe:animate-pulse"
      : chat?.available
        ? "bg-success"
        : "bg-subtle";
  return {
    label,
    color,
    describe(options: ReturnType<typeof useChatOptions>) {
      const usage = chat?.contextUsage ?? options.contextUsage;
      const model = usage?.model ?? options.model;
      const name = options.models.find(({ value }) => value === model)?.displayName;
      return [
        `Codex · ${label}`,
        name || model,
        options.reasoningEffort,
        usage && `Контекст: ${usage.totalTokens} из ${usage.maxTokens} токенов`,
      ]
        .filter(Boolean)
        .join(" · ");
    },
  };
}

export function ChatStatusIndicator({
  slot,
  status,
}: {
  slot: HTMLDivElement;
  status: ReturnType<typeof chatStatus>;
}) {
  return createPortal(
    <div
      className="flex items-center gap-1.5 text-xs text-subtle"
      role="status"
      title={status.label}
    >
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${status.color}`} />
      <span className="sr-only @[21rem]:not-sr-only">{status.label}</span>
    </div>,
    slot,
  );
}
