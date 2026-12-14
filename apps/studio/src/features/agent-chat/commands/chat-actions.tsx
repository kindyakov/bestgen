import type { ChatOperation } from "@bestgen/workerdeck/chat";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { BookmarkPlus, Plus, Undo2, Eraser } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";
import type { Ref } from "react";

export const operations = [
  { value: "narrate", label: "Озвучка", description: "Подготовить озвучку" },
  { value: "export", label: "Экспорт MP4", description: "Экспортировать текущий ролик" },
  {
    value: "narrate-and-export",
    label: "MP4 с озвучкой",
    description: "Подготовить озвучку и экспортировать MP4",
  },
] as const;

export function ChatActions({
  scene,
  publish,
  canUndo,
  clearContext,
  clearDisabled,
  triggerRef,
  onPublish,
  onUndo,
  onOperation,
  onClear,
}: {
  scene: boolean;
  publish: boolean;
  canUndo: boolean;
  clearContext?: boolean;
  clearDisabled: boolean;
  triggerRef: Ref<HTMLButtonElement>;
  onPublish: () => void;
  onUndo: () => void;
  onOperation: (action: ChatOperation) => void;
  onClear: () => void;
}) {
  if (scene && !canUndo && !clearContext) return null;
  return (
    <Menu
      onAction={(value) => {
        const item = operations.find((item) => item.value === value);
        if (item) onOperation(item.value);
        else if (value === "publish") onPublish();
        else if (value === "clear") onClear();
        else if (value === "undo") onUndo();
      }}
    >
      <MenuTrigger
        ref={triggerRef}
        render={<ActionButton intent="quiet" className="size-8 min-h-8 px-0" />}
        aria-label="Добавить действие"
        title="Добавить действие"
      >
        <Plus aria-hidden="true" className="size-4" />
      </MenuTrigger>
      <MenuContent className="z-50 min-w-48 rounded-lg border border-edge bg-panel p-1 text-sm text-ink shadow-xl">
        {!scene &&
          operations.map((item) => (
            <MenuItem
              key={item.value}
              value={item.value}
              className="cursor-pointer rounded-md px-3 py-2 data-highlighted:bg-control-hover"
            >
              {item.label}
            </MenuItem>
          ))}
        {!scene && (
          <MenuItem
            value="publish"
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-highlighted:bg-control-hover"
          >
            <BookmarkPlus aria-hidden="true" className="size-4" />{" "}
            {publish ? "Скрыть настройки публикации" : "Сохранить в библиотеку"}
          </MenuItem>
        )}
        {clearContext && (
          <MenuItem
            value="clear"
            disabled={clearDisabled}
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-disabled:cursor-default data-disabled:opacity-45 data-highlighted:bg-control-hover"
          >
            <Eraser aria-hidden className="size-4" /> Очистить контекст
          </MenuItem>
        )}
        {canUndo && (
          <MenuItem
            value="undo"
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-highlighted:bg-control-hover"
          >
            <Undo2 aria-hidden="true" className="size-4" /> Отменить правку агента
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}
