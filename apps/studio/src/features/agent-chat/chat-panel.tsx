"use client";

import "./chat-toolbar.css";

import { useRef, useState } from "react";
import type { BriefField } from "@/shared/api/brief";
import type { OpenProject } from "@/shared/api/projects";
import { ChatHeader, useExpandedChat, type Engine } from "./chat-header";
import { Conversation, type SceneFocus } from "./conversation/conversation";

export type { SceneFocus };

export function ChatPanel({
  project,
  scene,
  onClearScene,
  onOpenDocument,
  onUpdated,
  onStartupPart,
}: {
  project: OpenProject;
  scene?: SceneFocus;
  onClearScene: (scene: SceneFocus) => void;
  onOpenDocument: (field: BriefField) => void;
  onUpdated: (project: OpenProject) => void;
  onStartupPart: (part: "chat") => void;
}) {
  const [engine, setEngine] = useState<Engine>("codex");
  const dropTarget = useRef<HTMLElement>(null);
  const display = useExpandedChat(dropTarget);
  const [statusSlot, setStatusSlot] = useState<HTMLDivElement | null>(null);
  return (
    <aside
      ref={dropTarget}
      data-agent-chat=""
      data-chat-width={display.expanded ? display.width.value : undefined}
      className={`bestgen-chat wd-root flex min-w-0 flex-col overflow-hidden bg-panel ${display.expanded ? "fixed inset-0 z-30" : "relative h-[min(47rem,calc(100svh-8.5rem))] min-h-[28rem] rounded-xl border border-edge md:col-span-2 lg:col-span-1 lg:h-full lg:min-h-0"}`}
      aria-label="Чат с агентом"
    >
      <ChatHeader
        {...display}
        engine={engine}
        onEngine={setEngine}
        onOpenDocument={onOpenDocument}
        statusSlot={setStatusSlot}
      />
      <Conversation
        dropTarget={dropTarget}
        key={engine}
        project={project}
        scene={scene}
        onClearScene={onClearScene}
        engine={engine}
        statusSlot={statusSlot}
        onOpenDocument={onOpenDocument}
        onUpdated={onUpdated}
        onStartupPart={onStartupPart}
      />
    </aside>
  );
}
