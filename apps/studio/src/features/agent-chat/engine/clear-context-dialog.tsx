"use client";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import type { RefObject } from "react";
import { apiRequest } from "@/shared/api/request";
import { ActionButton } from "@/shared/ui/action-button";
import type { Chat } from "../connection/chat-poll";

export function ClearContextDialog({
  open,
  path,
  projectName,
  disabled,
  returnFocus,
  onCleared,
  onClose,
}: {
  open: boolean;
  path: string;
  projectName: string;
  disabled?: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onCleared: (chat: Chat) => void;
  onClose: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      pendingAnnouncement="Очищаем контекст Codex"
    >
      <AlertDialogContent
        data-studio-overlay
        finalFocus={() => returnFocus.current}
        className="fixed inset-0 z-40 m-auto h-fit max-h-[85dvh] w-[min(30rem,calc(100vw-1.5rem))] max-w-none transform-none overflow-auto rounded-xl border border-edge bg-panel p-4 text-ink shadow-2xl sm:p-5"
      >
        <AlertDialogTitle className="text-base font-semibold">
          Очистить контекст Codex?
        </AlertDialogTitle>
        <AlertDialogDescription className="mt-2 wrap-anywhere text-sm text-subtle">
          Сообщения в чате варианта «{projectName}» останутся видны. Следующий запрос Codex начнёт
          без контекста этой переписки. Файлы, монтаж и черновик сохранятся.
        </AlertDialogDescription>
        <AlertDialogClose
          value="confirm"
          disabled={disabled}
          data-agent-confirm={`Начинает новый контекст в чате Codex варианта «${projectName}»`}
          action={async () => onCleared(await apiRequest<Chat>(`${path}/clear`, "POST", {}))}
          render={(props, { error, pending }) => (
            <>
              {error != null && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {error instanceof Error ? error.message : "Не удалось очистить контекст."}
                </p>
              )}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <AlertDialogClose render={<ActionButton />}>Отмена</AlertDialogClose>
                <ActionButton {...props} intent="danger">
                  {pending ? "Очищаем…" : "Подтвердить очистку"}
                </ActionButton>
              </div>
            </>
          )}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}
