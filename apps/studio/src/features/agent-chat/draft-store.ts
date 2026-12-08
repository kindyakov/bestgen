import { create } from "zustand";

type Attachment = { key: string; file: File };
type Draft = {
  text: string;
  files: Attachment[];
  sending: boolean;
  version: number;
  error?: string;
};

export const emptyDraft: Draft = { text: "", files: [], sending: false, version: 0 };

type DraftStore = {
  drafts: Partial<Record<string, Draft>>;
  update: (chat: string, change: (draft: Draft) => Draft) => void;
};

export const useChatDrafts = create<DraftStore>((set) => ({
  drafts: {},
  update: (chat, change) =>
    set((state) => {
      const current = state.drafts[chat] ?? emptyDraft;
      const next = change(current);
      return next === current ? state : { drafts: { ...state.drafts, [chat]: next } };
    }),
}));
