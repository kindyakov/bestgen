import { create } from "zustand";
import { persist } from "zustand/middleware";

type WorkspaceState = {
  activeFolder?: string;
  recentFolders: string[];
  rememberFolder: (folder: string, projectFolder?: string) => void;
};

function validFolders(value: unknown) {
  return Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === "string" && Boolean(entry))
        .slice(0, 6)
    : [];
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      recentFolders: [],
      rememberFolder: (folder, projectFolder = folder) =>
        set((state) => ({
          activeFolder: folder,
          recentFolders: [
            projectFolder,
            ...state.recentFolders.filter((value) => value !== projectFolder && value !== folder),
          ].slice(0, 6),
        })),
    }),
    {
      name: "bestgen.workspace",
      skipHydration: true,
      partialize: ({ activeFolder, recentFolders }) => ({ activeFolder, recentFolders }),
      merge: (stored, current) => {
        if (!stored || typeof stored !== "object") return current;
        const saved = stored as Partial<WorkspaceState>;
        return {
          ...current,
          activeFolder: typeof saved.activeFolder === "string" ? saved.activeFolder : undefined,
          recentFolders: validFolders(saved.recentFolders),
        };
      },
    },
  ),
);

export async function restoreWorkspace() {
  await useWorkspaceStore.persist.rehydrate();
  const state = useWorkspaceStore.getState();
  if (state.activeFolder || state.recentFolders.length) return state.activeFolder;
  try {
    const recentFolders = validFolders(
      JSON.parse(localStorage.getItem("bestgen.recent-projects") ?? "[]"),
    );
    if (recentFolders.length) {
      useWorkspaceStore.setState({ recentFolders, activeFolder: recentFolders[0] });
      return recentFolders[0];
    }
  } catch {
    return undefined;
  }
}
