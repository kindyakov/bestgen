import { Input } from "@ui-sdk/react/input";
import { useState, type RefObject } from "react";
import { ActionButton } from "@/shared/ui/action-button";

export function PauseControl({
  editor,
  disabled,
  onChange,
}: {
  editor: RefObject<HTMLTextAreaElement | null>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [seconds, setSeconds] = useState("1.5");
  function insert() {
    const text = editor.current;
    if (!text) return;
    const marker = "[pause:" + Number(seconds) + "]";
    const start = text.selectionEnd;
    onChange(text.value.slice(0, start) + marker + text.value.slice(start));
    text.focus();
    requestAnimationFrame(() =>
      text.setSelectionRange(start + marker.length, start + marker.length),
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-3 px-5 pb-3 sm:px-8">
      <label className="grid gap-1 text-xs text-subtle">
        Пауза, с
        <Input
          type="number"
          min="0.01"
          max="7200"
          step="0.01"
          value={seconds}
          onValueChange={setSeconds}
          disabled={disabled}
          className="min-h-9 w-24 rounded-md border border-edge bg-canvas px-2 text-sm text-ink"
        />
      </label>
      <ActionButton
        disabled={disabled || !(Number(seconds) >= 0.01 && Number(seconds) <= 7200)}
        onClick={insert}
      >
        Вставить паузу
      </ActionButton>
    </div>
  );
}
