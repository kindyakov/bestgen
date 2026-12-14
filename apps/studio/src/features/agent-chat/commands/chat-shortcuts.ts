import { operations } from "./chat-actions";
import type { Chat } from "../connection/chat-poll";
import { parseChatCommand } from "./parse-chat-command";

type ShortcutOptions = {
  codex: boolean;
  running: boolean;
  scene: boolean;
  data?: Chat;
  canClear: boolean;
  canCompact: boolean;
  onHelp: (text: string) => void;
  onStatus: () => void;
  onContext: (command: "clear" | "compact", messageId: string) => Promise<void>;
  onStop: () => Promise<void>;
  onUndo: () => Promise<void>;
};

export function chatShortcuts({
  codex,
  running,
  scene,
  data,
  canClear,
  canCompact,
  onHelp,
  onStatus,
  onContext,
  onStop,
  onUndo,
}: ShortcutOptions) {
  const shortcuts = [
    { name: "help", description: "Показать доступные команды", show: codex, run: showHelp },
    {
      name: "status",
      description: "Показать состояние чата, модель и контекст",
      show: codex,
      run: onStatus,
    },
    ...operations.map(({ value, description }) => ({
      name: value,
      description,
      show: !running && !scene,
    })),
    { name: "review", description: "Проверить проект и перечислить проблемы", show: !running },
    {
      name: "stop",
      description: "Остановить запрос агента",
      show: Boolean(running && data?.canInterrupt),
      run: onStop,
    },
    {
      name: "undo",
      description: "Отменить правку агента",
      show: Boolean(!running && data?.undo),
      run: onUndo,
    },
    {
      name: "clear",
      description: "Начать новый контекст Codex",
      show: codex && canClear,
      run: (messageId: string) => onContext("clear", messageId),
    },
    {
      name: "compact",
      description: "Сжать контекст Codex",
      show: codex && canCompact,
      run: (messageId: string) => onContext("compact", messageId),
    },
  ];
  const suggestions = shortcuts
    .filter(({ show }) => show)
    .map(({ name, description }) => ({ name, description }));

  function showHelp() {
    onHelp(suggestions.map(({ name, description }) => `/${name} — ${description}`).join("\n"));
  }

  function resolve(text: string) {
    const { command, task } = parseChatCommand(text);
    const match = shortcuts.find(({ name }) => name === command);
    if (codex && command !== undefined && !match)
      throw new Error(`Неизвестная команда /${command}. Доступные команды показывает /help.`);
    const localAction = match && "run" in match ? match.run : undefined;
    const run = codex
      ? localAction
      : (command === "stop" || command === "undo") && !task
        ? localAction
        : undefined;
    if (run && task) throw new Error(`Команда /${command} не принимает аргументы.`);
    return { command, task, run };
  }

  return { suggestions, resolve };
}
