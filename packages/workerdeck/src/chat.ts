export type ChatMessage = {
  id: string;
  role: "author" | "agent";
  text: string;
  turn?: string;
  attachmentNames?: string[];
};

export type ChatEntry =
  | ChatMessage
  | { id: string; kind: "tool"; name: string; status: "running" | "settled" | "failed" }
  | { id: string; kind: "result"; failed: boolean; durationMs: number; totalCostUsd: number };

export interface ChatState {
  messages: ChatEntry[];
  streamingText?: string;
  running: boolean;
  canInterrupt?: boolean;
  issue?: string;
  reload?: string;
  exportId?: string;
  permission?: { id: string; name: string; description?: string };
  undo?: string;
}

export type ChatOperation = "edit" | "narrate" | "export" | "narrate-and-export";
