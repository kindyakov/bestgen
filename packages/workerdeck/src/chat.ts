import type { InteractiveMessage } from "@bestgen/interactive-chat/message";

export type TurnEvent = import("@workerdeck/client").SessionHandleEvents["event"];

export type ChatAttachment = { name: string; imageId?: string };

export type ChatContextUsage = { totalTokens: number; maxTokens: number; model?: string };

export type ChatMessage = {
  id: string;
  role: "author" | "agent";
  text: string;
  turn?: string;
  createdAt?: number;
  attachmentNames?: string[];
  attachments?: ChatAttachment[];
  interactive?: InteractiveMessage;
};

export type ChatQuestion = {
  id: string;
  questions: {
    question: string;
    header?: string;
    options: { label: string; description?: string }[];
    multiSelect?: boolean;
  }[];
  expiresAt?: number;
};

export type ChatSubagent = {
  id: string;
  turn: string;
  name?: string;
  task?: string;
  status: "running" | "done" | "failed" | "unknown";
  result?: string;
};

export type ChatEntry =
  | ChatMessage
  | {
      id: string;
      kind: "tool";
      name: string;
      status: "running" | "settled" | "failed";
      input?: unknown;
      result?: { text: string; isError: boolean; truncated?: boolean; totalChars?: number };
    }
  | { id: string; kind: "result"; failed: boolean; durationMs: number; totalCostUsd: number };

export interface ChatState {
  messages: ChatEntry[];
  streamingText?: string;
  contextUsage?: ChatContextUsage;
  running: boolean;
  canInterrupt?: boolean;
  issue?: string;
  reload?: string;
  exportId?: string;
  permission?: { id: string; name: string; description?: string };
  question?: ChatQuestion;
  subagents?: ChatSubagent[];
  undo?: string;
}

export type ToolChatEntry = Extract<ChatEntry, { kind: "tool" }>;
export type ChatChange =
  | { index: number; entry: ChatEntry }
  | ({ index: number } & Pick<ToolChatEntry, "status" | "result">);

export type ChatPoll = Omit<ChatState, "messages"> & {
  available: boolean;
  cursor: string;
  messages?: ChatEntry[];
  changes?: ChatChange[];
};

export type ChatOperation = "edit" | "narrate" | "export" | "narrate-and-export";
