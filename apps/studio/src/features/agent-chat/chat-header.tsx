import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Files, Maximize2, MessageSquareText, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { projectDocuments } from "@/features/video-brief/documents";
import type { BriefField } from "@/shared/api/brief";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { ChatWidthMenu, useChatWidth } from "./chat-width";

const engines = [
  { value: "codex", label: "Codex" },
  { value: "claude", label: "Claude Code" },
] as const;
export type Engine = (typeof engines)[number]["value"];

export function useExpandedChat(panel: RefObject<HTMLElement | null>) {
  const [expanded, setExpanded] = useState(false);
  const width = useChatWidth();
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!expanded || !panel.current) return;
    const root = panel.current;
    const overflow = document.body.style.overflow;
    const excluded: HTMLElement[] = [];
    for (
      let child: HTMLElement | null = root;
      child?.parentElement && child !== document.body;
      child = child.parentElement
    ) {
      for (const sibling of child.parentElement.children) {
        if (
          sibling instanceof HTMLElement &&
          sibling !== child &&
          !sibling.inert &&
          !sibling.matches('[data-studio-overlay], [role="dialog"], script, style, nextjs-portal')
        ) {
          sibling.inert = true;
          excluded.push(sibling);
        }
      }
    }
    document.body.style.overflow = "hidden";
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (
        document.querySelector(
          '[role="dialog"][data-open], [role="menu"][data-open], [role="listbox"][data-open], [data-streamdown="table-fullscreen"], [aria-expanded="true"][aria-haspopup], [role="dialog"][aria-modal="true"]:not([hidden])',
        )
      )
        return;
      if (document.activeElement === document.body || root.contains(document.activeElement))
        setExpanded(false);
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      document.body.style.overflow = overflow;
      excluded.forEach((element) => {
        element.inert = false;
      });
      if (previous.current?.isConnected) previous.current.focus({ preventScroll: true });
    };
  }, [expanded, panel]);
  return {
    expanded,
    width,
    toggle: () => {
      if (!expanded)
        previous.current =
          panel.current?.querySelector<HTMLElement>('[contenteditable="true"]:focus') ?? null;
      setExpanded(!expanded);
    },
  };
}

export function ChatHeader({
  engine,
  onEngine,
  onOpenDocument,
  statusSlot,
  expanded,
  width,
  toggle,
}: {
  engine: Engine;
  onEngine: (engine: Engine) => void;
  onOpenDocument: (field: BriefField) => void;
  statusSlot: (node: HTMLDivElement | null) => void;
  expanded: boolean;
  width: ReturnType<typeof useChatWidth>;
  toggle: () => void;
}) {
  const expandLabel = expanded ? "Свернуть чат" : "Развернуть чат";
  const ExpandIcon = expanded ? Minimize2 : Maximize2;
  const button = "size-8 min-h-8! shrink-0 px-0!";
  return (
    <header className="@container flex h-11 shrink-0 items-center gap-1 border-b border-edge px-2">
      <div className="mr-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 pl-1">
        <h2 className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold">
          <MessageSquareText aria-hidden className="size-4 shrink-0 text-focus" /> Чат
          <span className={expanded ? "-ml-1 hidden sm:inline" : "-ml-1 hidden @[23rem]:inline"}>
            с агентом
          </span>
        </h2>
        <div className="min-w-0 text-pretty" ref={statusSlot} />
      </div>
      {expanded && <ChatWidthMenu width={width} />}
      <Menu
        onAction={(value) => {
          const doc = projectDocuments.find((item) => item.field === value);
          if (doc) onOpenDocument(doc.field);
        }}
      >
        <MenuTrigger
          aria-label="Документы ролика"
          title="Документы ролика"
          render={<ActionButton intent="quiet" className={button} />}
        >
          <Files aria-hidden className="size-4" />
        </MenuTrigger>
        <MenuContent className="z-50 min-w-40 rounded-lg border border-edge bg-panel p-1 text-sm text-ink shadow-xl">
          {projectDocuments.map(({ field, label, icon: Icon }) => (
            <MenuItem
              key={field}
              value={field}
              className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-highlighted:bg-control-hover"
            >
              <Icon aria-hidden className="size-4 text-subtle" />
              {label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <StudioSelect
        label="Агент"
        value={engine}
        onChange={onEngine}
        options={engines}
        className="h-7 min-h-7! w-auto min-w-0 shrink-0"
      />
      <ActionButton
        aria-label={expandLabel}
        title={expandLabel}
        intent="quiet"
        className={button}
        onMouseDown={(event) => {
          if (document.activeElement?.matches('[contenteditable="true"]')) event.preventDefault();
        }}
        onClick={toggle}
      >
        <ExpandIcon aria-hidden className="size-4" />
      </ActionButton>
    </header>
  );
}
