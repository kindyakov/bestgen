import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { MoveHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";

const widths = [
  { value: "comfortable", label: "Комфортная" },
  { value: "wide", label: "Широкая" },
  { value: "full", label: "Полная" },
] as const;
type Width = (typeof widths)[number]["value"];
const key = "bestgen.chat-width";

export function useChatWidth() {
  const [value, setValue] = useState<Width>("wide");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      setValue(widths.find((option) => option.value === saved)?.value ?? "wide");
    } catch {
      /* Storage can be disabled in an embedded browser. */
    }
  }, []);
  return {
    value,
    select(next: Width) {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // A WebView can allow reads while rejecting writes at its storage quota.
      }
    },
  };
}

export function ChatWidthMenu({ width }: { width: ReturnType<typeof useChatWidth> }) {
  return (
    <Menu>
      <MenuTrigger
        aria-label="Ширина чата"
        title="Ширина чата"
        render={<ActionButton intent="quiet" className="size-8 min-h-8! shrink-0 px-0!" />}
      >
        <MoveHorizontal aria-hidden className="size-4" />
      </MenuTrigger>
      <MenuContent className="z-50 min-w-44 rounded-lg border border-edge bg-panel p-1 text-sm text-ink shadow-xl">
        <div className="px-2 py-1 text-xs font-medium text-subtle">Ширина</div>
        <MenuRadioGroup<Width>
          name="chat-width"
          aria-label="Ширина"
          value={width.value}
          onValueChange={width.select}
        >
          {widths.map(({ value, label }) => (
            <MenuRadioItem
              key={value}
              value={value}
              closeOnSelect
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 data-highlighted:bg-control-hover"
            >
              <span aria-hidden className="size-1.5">
                <MenuItemIndicator className="block size-full rounded-full bg-focus" />
              </span>
              {label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
