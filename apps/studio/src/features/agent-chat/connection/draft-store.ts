import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { parseChatCommand } from "../commands/parse-chat-command";

type Attachment = { key: string; file: File };
type Draft = {
  messageId?: string;
  text: string;
  files: Attachment[];
  sending: boolean;
  version: number;
  error?: string;
};

export const emptyDraft: Draft = { text: "", files: [], sending: false, version: 0 };

export function isCompactDraft(path: string, text: string) {
  if (!path.endsWith("/chat/codex")) return false;
  const { command, task } = parseChatCommand(text);
  return command === "compact" && !task;
}

type DraftStore = {
  drafts: Partial<Record<string, Draft>>;
  update: (chat: string, change: (draft: Draft) => Draft) => void;
};

const localDraftStorage: StateStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep the draft usable in memory if local storage is unavailable or full.
    }
  },
  removeItem: (key) => localStorage.removeItem(key),
};

export const useChatDrafts = create<DraftStore>()(
  persist(
    (set, get) => ({
      drafts: {},
      update(chat, change) {
        const current = get().drafts[chat] ?? emptyDraft;
        const next = change(current);
        if (next !== current) set((state) => ({ drafts: { ...state.drafts, [chat]: next } }));
      },
    }),
    {
      name: "bestgen.chat-drafts",
      storage: createJSONStorage(() => localDraftStorage),
      partialize: ({ drafts }) => ({
        pending: Object.fromEntries(
          Object.entries(drafts).flatMap(([chat, draft]) =>
            draft?.messageId ? [[chat, draft.messageId]] : [],
          ),
        ),
        texts: Object.fromEntries(
          Object.entries(drafts).flatMap(([chat, draft]) =>
            draft?.text ? [[chat, draft.text]] : [],
          ),
        ),
      }),
      merge(stored, current) {
        const texts = (stored as { texts?: unknown } | undefined)?.texts;
        const pending = (stored as { pending?: Record<string, unknown> } | undefined)?.pending;
        if (!texts || typeof texts !== "object") return current;
        return {
          ...current,
          drafts: Object.fromEntries(
            Object.entries(texts).flatMap(([chat, text]) => {
              const id = pending?.[chat];
              return typeof text === "string"
                ? [
                    [
                      chat,
                      { ...emptyDraft, text, messageId: typeof id === "string" ? id : undefined },
                    ],
                  ]
                : [];
            }),
          ),
        };
      },
    },
  ),
);
