"use client";

import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Clapperboard, FolderOpen, RefreshCw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChatPanel } from "@/features/agent-chat/chat-panel";
import { ExportControls } from "@/features/exports/export-controls";
import { ProjectPicker } from "@/features/projects/project-picker";
import {
  pickProjectFolder,
  requestProject,
  type OpenProject,
  type ProjectFormat,
} from "@/shared/api/projects";
import { ThemeControl } from "@/shared/theme/theme-control";
import { ActionButton } from "@/shared/ui/action-button";
import { WorkspaceSidebar } from "./workspace-sidebar";
import { restoreWorkspace, useWorkspaceStore } from "./workspace-store";

const TimelinePanel = dynamic(
  () => import("./timeline/timeline-panel").then((value) => value.TimelinePanel),
  { ssr: false },
);
const PreviewPane = dynamic(() => import("./preview-pane").then((value) => value.PreviewPane), {
  ssr: false,
});

export function EditorScreen() {
  const [project, setProject] = useState<OpenProject>();
  const folders = useWorkspaceStore((state) => state.recentFolders);
  const rememberFolder = useWorkspaceStore((state) => state.rememberFolder);
  const [picker, setPicker] = useState(false);
  const [pending, setPending] = useState<"dialog" | "project">();
  const [problem, setProblem] = useState("");
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [restoring, setRestoring] = useState(true);
  const folderDialog = useRef<AbortController | null>(null);
  const updateCurrentProject = useCallback((updated: OpenProject) => {
    setProject((current) => (current?.projectId === updated.projectId ? updated : current));
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const folder = await restoreWorkspace();
        if (!active || !folder) return;
        const opened = await requestProject(folder);
        if (active) {
          rememberFolder(opened.folder);
          setProject(opened);
        }
      } catch (error) {
        if (active)
          setProblem(error instanceof Error ? error.message : "Не удалось восстановить проект.");
      } finally {
        if (active) setRestoring(false);
      }
    })();
    return () => {
      active = false;
      folderDialog.current?.abort();
    };
  }, [rememberFolder]);

  function cancelFolderDialog() {
    const dialog = folderDialog.current;
    if (!dialog) return;
    folderDialog.current = null;
    dialog.abort();
    setPending(undefined);
  }

  async function loadProject(folder: string, format?: ProjectFormat) {
    cancelFolderDialog();
    setPending("project");
    setProblem("");
    try {
      const opened = await requestProject(folder, format);
      setProject(opened);
      setPicker(false);
      setPreviewAttempt((attempt) => attempt + 1);
      rememberFolder(opened.folder);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось открыть проект.");
    } finally {
      setPending(undefined);
    }
  }

  async function pickFolder(format: ProjectFormat) {
    const dialog = new AbortController();
    folderDialog.current = dialog;
    setPending("dialog");
    setProblem("");
    try {
      const selected = await pickProjectFolder(dialog.signal);
      if (folderDialog.current === dialog && selected) {
        folderDialog.current = null;
        await loadProject(selected, format);
      }
    } catch (error) {
      if (!dialog.signal.aborted) {
        setProblem(error instanceof Error ? error.message : "Не удалось выбрать папку.");
      }
    } finally {
      if (folderDialog.current === dialog) {
        folderDialog.current = null;
        setPending(undefined);
      }
    }
  }

  const projectPicker = (
    <ProjectPicker
      compact={Boolean(project)}
      folders={project ? [] : folders}
      pending={restoring ? "project" : pending}
      problem={problem}
      onOpen={loadProject}
      onChoose={pickFolder}
      onCancel={cancelFolderDialog}
    />
  );

  const openProjectAction = (
    <Dialog
      open={picker}
      onOpenChange={(open) => {
        if (!open && pending === "project") return;
        if (!open) cancelFolderDialog();
        setProblem("");
        setPicker(open);
      }}
    >
      <DialogTrigger
        render={<ActionButton intent="quiet" className="min-h-8 w-auto px-2 text-xs" />}
        aria-label="Открыть папку"
      >
        <FolderOpen aria-hidden="true" className="size-3.5" />
        Открыть
      </DialogTrigger>
      <DialogBackdrop className="fixed inset-0 z-40 bg-black/60" />
      <DialogContent className="fixed inset-0 z-40 m-auto h-fit transform-none max-h-[85svh] w-[min(39rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-edge bg-panel p-5 text-ink shadow-2xl sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <DialogTitle className="text-lg font-semibold">Открыть проект</DialogTitle>
          <DialogClose render={<ActionButton intent="quiet" />} aria-label="Закрыть">
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>
        {projectPicker}
      </DialogContent>
    </Dialog>
  );

  return (
    <div className="min-h-svh bg-canvas text-ink">
      <header className="border-b border-edge bg-panel">
        <div className="mx-auto flex min-h-16 max-w-[112rem] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:px-6">
          <div className="mr-auto flex min-w-0 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2.5 font-bold tracking-tight">
              <span className="grid size-8 place-items-center rounded-lg bg-action text-on-action">
                <Clapperboard aria-hidden="true" className="size-[1.1rem]" />
              </span>
              Bestgen
            </div>
            {project && (
              <div className="min-w-0 border-l border-edge pl-3">
                <h1
                  className="max-w-[38vw] truncate text-sm font-semibold leading-tight"
                  title={project.name}
                >
                  {project.name}
                </h1>
                <p
                  className="hidden max-w-[38vw] truncate text-[0.7rem] leading-4 text-subtle sm:block"
                  title={project.folder}
                >
                  {project.folder}
                </p>
              </div>
            )}
          </div>
          <ThemeControl />
          {project && (
            <ExportControls
              key={`${project.projectId}/${project.revision}`}
              projectId={project.projectId}
              revision={project.revision}
            />
          )}
        </div>
      </header>
      {!project ? (
        <main className="mx-auto max-w-5xl px-5 pt-[clamp(2.5rem,10svh,7.5rem)] pb-12 sm:px-8">
          {projectPicker}
        </main>
      ) : (
        <Workspace
          key={project.projectId}
          project={project}
          onUpdated={updateCurrentProject}
          previewAttempt={previewAttempt}
          folders={folders}
          openProjectAction={openProjectAction}
          refreshing={pending === "project" && !picker}
          reloadError={picker ? "" : problem}
          onReload={() => loadProject(project.folder)}
          onOpen={loadProject}
        />
      )}
    </div>
  );
}

function Workspace({
  project,
  folders,
  openProjectAction,
  onUpdated,
  previewAttempt,
  refreshing,
  reloadError,
  onReload,
  onOpen,
}: {
  project: OpenProject;
  folders: string[];
  openProjectAction: ReactNode;
  onUpdated: (project: OpenProject) => void;
  previewAttempt: number;
  refreshing: boolean;
  reloadError: string;
  onReload: () => void;
  onOpen: (folder: string) => void;
}) {
  const resumeAt = useRef(0);
  const resumePick = useRef<{ hfId?: string; id: string | null; properties: boolean } | null>(null);
  const [player, setPlayer] = useState<HyperframesPlayer | null>(null);

  return (
    <main className="mx-auto grid max-w-[112rem] items-start gap-3 px-3 py-3 sm:px-5 md:grid-cols-[minmax(13rem,0.42fr)_minmax(0,1fr)] lg:h-[max(42rem,calc(100svh-4rem-1px))] lg:grid-cols-[minmax(11.5rem,0.7fr)_minmax(0,1.9fr)_minmax(17.5rem,1fr)] lg:items-stretch xl:grid-cols-[minmax(13rem,0.65fr)_minmax(0,2.2fr)_minmax(20rem,1fr)]">
      <WorkspaceSidebar
        project={project}
        folders={folders}
        opening={refreshing}
        openProjectAction={openProjectAction}
        onOpen={onOpen}
        onUpdated={onUpdated}
      />
      <div className="flex min-w-0 flex-col gap-3 lg:min-h-0">
        <PreviewPane
          key={`${project.revision}/${previewAttempt}`}
          project={project}
          onUpdated={onUpdated}
          resumePick={resumePick}
          resumeAt={resumeAt}
          onPlayer={setPlayer}
          actions={
            <ActionButton
              intent="quiet"
              disabled={refreshing}
              onClick={onReload}
              aria-label="Обновить превью"
              title="Обновить превью"
            >
              <RefreshCw
                aria-hidden="true"
                className={`size-4 ${refreshing ? "motion-safe:animate-spin" : ""}`}
              />
            </ActionButton>
          }
        />
        {reloadError && (
          <p role="alert" className="text-sm text-danger">
            {reloadError}
          </p>
        )}
        <TimelinePanel project={project} player={player} onUpdated={onUpdated} />
      </div>
      <ChatPanel project={project} onUpdated={onUpdated} />
    </main>
  );
}
