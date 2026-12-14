import { PromptArea, usePromptAreaState } from "@workerdeck/ui";
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ActionButton } from "@/shared/ui/action-button";

export function ComposerEntry({
  initialText,
  saveText,
  triggers,
  sending,
  running,
  compacting,
  hasFiles,
  onSubmit,
  onInterrupt,
  onImagePaste,
  children,
}: {
  initialText: string;
  saveText: (text: string) => void;
  triggers: React.ComponentProps<typeof PromptArea>["triggers"];
  sending: boolean;
  running: boolean;
  compacting: boolean;
  hasFiles: boolean;
  onSubmit: (text: string) => void;
  onInterrupt: () => void;
  onImagePaste?: (file: File) => void;
  children: ReactNode;
}) {
  const [shortcutsVisible, setShortcutsVisible] = useState(false);
  const { bind, plainText, isEmpty } = usePromptAreaState({
    initialValue: initialText ? [{ type: "text", text: initialText }] : [],
  });
  useEffect(() => saveText(plainText), [plainText, saveText]);
  const canSend = !sending && !compacting && (!isEmpty || hasFiles);
  const interrupt = running && (compacting || (!canSend && !sending));
  function submit() {
    if (canSend) onSubmit(plainText.trim());
  }
  return (
    <>
      <PromptArea
        {...bind}
        triggers={triggers}
        markdown={false}
        normalizeBullets={false}
        disabled={sending}
        placeholder="Напишите задачу агенту…"
        aria-label="Сообщение агенту"
        minHeight={28}
        maxHeight={192}
        onSubmit={submit}
        onEscape={shortcutsVisible ? () => setShortcutsVisible(false) : undefined}
        onKeyDown={(event) => {
          if (event.key === "?" && isEmpty && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            setShortcutsVisible(true);
          } else if (shortcutsVisible) {
            setShortcutsVisible(false);
          }
        }}
        onImagePaste={onImagePaste}
        className="px-3 pt-2.5 text-sm text-ink"
      />
      {shortcutsVisible && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-1 text-xs text-subtle">
          <span>
            <kbd className="text-ink">/</kbd> команды
          </span>
          <span>
            <kbd className="text-ink">@</kbd> файлы проекта
          </span>
          <span>
            <kbd className="text-ink">$</kbd> навыки
          </span>
        </div>
      )}
      <div className="chat-toolbar mx-2 mt-1 flex items-center justify-between gap-2 border-t border-edge/60 py-1.5">
        {children}
        <ActionButton
          intent={interrupt ? "secondary" : "primary"}
          aria-label={interrupt ? "Остановить агента" : "Отправить"}
          className="size-8 min-h-8 shrink-0 rounded-full px-0"
          disabled={!interrupt && !canSend}
          onClick={interrupt ? onInterrupt : submit}
        >
          {interrupt ? (
            <Square aria-hidden className="size-3" />
          ) : (
            <ArrowUp aria-hidden className="size-4" />
          )}
        </ActionButton>
      </div>
    </>
  );
}
