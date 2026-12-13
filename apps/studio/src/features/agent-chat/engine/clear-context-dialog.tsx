"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import { ActionButton } from "@/shared/ui/action-button";
import type { Chat } from "../chat-poll";

export function ClearContextDialog({
  path,
  projectName,
  disabled,
  onCleared,
  onClose,
}: {
  path: string;
  projectName: string;
  disabled?: boolean;
  onCleared: (chat: Chat) => void;
  onClose: () => void;
}) {
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function clear() {
    if (disabled || pending.current) return;
    pending.current = true;
    setClearing(true);
    setError("");
    try {
      const chat = await apiRequest<Chat>(`${path}/clear`, "POST", {});
      onCleared(chat);
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось очистить контекст.");
      setClearing(false);
      pending.current = false;
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (pending.current) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-40 m-auto h-fit max-h-[85dvh] w-[min(30rem,calc(100vw-1.5rem))] max-w-none transform-none overflow-auto rounded-xl border border-edge bg-panel p-4 text-ink shadow-2xl sm:p-5"
      >
        <DialogTitle className="text-base font-semibold">Очистить контекст Codex?</DialogTitle>
        <DialogDescription className="mt-2 wrap-anywhere text-sm text-subtle">
          Сообщения в чате варианта «{projectName}» останутся видны. Следующий запрос Codex начнёт
          без контекста этой переписки. Файлы, монтаж и черновик сохранятся.
        </DialogDescription>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <DialogClose render={<ActionButton disabled={clearing} />}>Отмена</DialogClose>
          <ActionButton
            intent="danger"
            disabled={disabled || clearing}
            onClick={() => void clear()}
            data-agent-confirm={`Начинает новый контекст в чате Codex варианта «${projectName}»`}
          >
            {clearing ? "Очищаем…" : "Подтвердить очистку"}
          </ActionButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
