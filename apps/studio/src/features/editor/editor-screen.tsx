"use client";

import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { FolderOpen, RefreshCw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChatPanel, type SceneFocus } from "@/features/agent-chat/chat-panel";
import { ExportControls } from "@/features/exports/export-controls";
import { ProjectHeader } from "@/features/projects/project-header";
import { ProjectPicker } from "@/features/projects/project-picker";
import type { BriefField } from "@/shared/api/brief";
import {
  pickProjectFolder,
  refreshProject,
  requestCreateVariant,
  requestDeleteVariant,
  requestProject,
  requestRenameVariant,
  type NewProjectOptions,
  type OpenProject,
} from "@/shared/api/projects";
import { ThemeControl } from "@/shared/theme/theme-control";
import { ActionButton } from "@/shared/ui/action-button";
import { ProjectDocumentDialogs } from "./project-document-dialogs";
import { SettingsDrawer } from "./settings-drawer";
import { StudioLoader } from "./studio-loader";
import { WorkspaceSidebar } from "./workspace-sidebar";
import { restoreWorkspace, useWorkspaceStore } from "./workspace-store";

const TimelinePanel = dynamic(
  () => import("./timeline/timeline-panel").then((value) => value.TimelinePanel),
  { ssr: false },
);
const PreviewPane = dynamic(() => import("./preview-pane").then((value) => value.PreviewPane), {
  ssr: false,
});

const workspaceLoadingWindow = 2800;
type StartupPart = "preview" | "timeline" | "chat";

export function EditorScreen() {
  const [project, setProject] = useState<OpenProject>();
  const folders = useWorkspaceStore((state) => state.recentFolders);
  const rememberFolder = useWorkspaceStore((state) => state.rememberFolder);
  const [picker, setPicker] = useState(false);
  const [pending, setPending] = useState<"dialog" | "project">();
  const [problem, setProblem] = useState("");
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [restoring, setRestoring] = useState(true);
  const [startup, setStartup] = useState({ preview: false, timeline: false, chat: false });
  const [startupElapsed, setStartupElapsed] = useState(false);
  const folderDialog = useRef<AbortController | null>(null);
  const projectRequestActive = useRef(false);
  const markStartupPart = useCallback((part: StartupPart) => {
    setStartup((current) => (current[part] ? current : { ...current, [part]: true }));
  }, []);
  const projectId = project?.projectId;
  const folder = project?.folder;
  const [watchError, setWatchError] = useState("");
  const [reloading, setReloading] = useState(false);
  const refresh = useRef<(manual: boolean) => void>(null);
  const updateCurrentProject = useCallback(
    (updated: OpenProject) => {
      if (updated.projectId === projectId) refresh.current?.(false);
    },
    [projectId],
  );

  useEffect(() => {
    if (!projectId || !folder) return;
    const controller = new AbortController();
    let changes: EventSource;
    let reconnect: number | undefined;
    let inFlight: AbortController | undefined;
    const scheduleReconnect = () => {
      window.clearTimeout(reconnect);
      reconnect = window.setTimeout(() => request(false), 3000);
    };
    const subscribe = () => {
      window.clearTimeout(reconnect);
      changes = new EventSource(`/api/bestgen/projects/${projectId}/watch`);
      changes.onmessage = () => request(false);
      changes.onerror = () => {
        // A server restart clears the project registry. Reopen before retrying a closed stream.
        if (changes.readyState === EventSource.CLOSED) scheduleReconnect();
      };
    };
    let retryPlayer = false;
    let pending = false;
    let reading = false;
    // Save responses and file events can arrive out of order. Only publish a
    // disk snapshot if no other update arrived during the read.
    const readLatest = async () => {
      reading = true;
      while (pending && !controller.signal.aborted) {
        pending = false;
        try {
          inFlight = new AbortController();
          const signal = AbortSignal.any([
            controller.signal,
            inFlight.signal,
            AbortSignal.timeout(30000),
          ]);
          const next = await refreshProject(folder, signal);
          if (controller.signal.aborted || pending) continue;
          if (next.projectId !== projectId)
            throw new Error("Папка проекта изменилась. Откройте её заново.");
          if (changes.readyState === EventSource.CLOSED) subscribe();
          setWatchError("");
          setProject((current) =>
            current?.projectId === projectId && current.revision !== next.revision ? next : current,
          );
          if (retryPlayer) setPreviewAttempt((value) => value + 1);
        } catch (error) {
          if (!controller.signal.aborted && !pending) {
            if (changes.readyState === EventSource.CLOSED) scheduleReconnect();
            setWatchError(
              error instanceof Error && error.name !== "TimeoutError"
                ? error.message
                : "Не удалось обновить предпросмотр. Попробуйте ещё раз.",
            );
          }
        } finally {
          inFlight = undefined;
        }
      }
      reading = false;
      if (retryPlayer && !controller.signal.aborted) setReloading(false);
      retryPlayer = false;
    };
    const request = (manual: boolean) => {
      if (controller.signal.aborted) return;
      if (manual) {
        inFlight?.abort();
        retryPlayer = true;
        setProblem("");
        setReloading(true);
      }
      pending = true;
      if (!reading) void readLatest();
    };
    refresh.current = request;
    subscribe();
    return () => {
      window.clearTimeout(reconnect);
      changes.close();
      controller.abort();
      refresh.current = null;
    };
  }, [projectId, folder]);

  const openingWorkspace =
    Boolean(projectId) && !startupElapsed && !(startup.preview && startup.timeline && startup.chat);
  const showStartup = restoring || openingWorkspace || (!project && pending === "project");

  useEffect(() => {
    if (!openingWorkspace || restoring) return;
    const timer = window.setTimeout(() => setStartupElapsed(true), workspaceLoadingWindow);
    return () => window.clearTimeout(timer);
  }, [openingWorkspace, restoring]);

  useEffect(() => {
    const restore = new AbortController();
    const deadline = AbortSignal.timeout(15_000);
    void (async () => {
      try {
        const folder = await restoreWorkspace();
        if (restore.signal.aborted || !folder) return;
        const opened = await requestProject(
          folder,
          undefined,
          AbortSignal.any([restore.signal, deadline]),
        );
        if (!restore.signal.aborted) {
          rememberFolder(opened.folder, opened.variant?.projectFolder);
          setProject(opened);
        }
      } catch (error) {
        if (!restore.signal.aborted) {
          setProblem(
            deadline.aborted || !(error instanceof Error)
              ? "Не удалось восстановить проект. Попробуйте открыть папку ещё раз."
              : error.message,
          );
        }
      } finally {
        if (!restore.signal.aborted) setRestoring(false);
      }
    })();
    return () => {
      restore.abort();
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

  async function changeProject(request: () => Promise<OpenProject>) {
    if (projectRequestActive.current) throw new Error("Дождитесь открытия текущего ролика.");
    projectRequestActive.current = true;
    cancelFolderDialog();
    setPending("project");
    setProblem("");
    try {
      const opened = await request();
      setProject(opened);
      setWatchError("");
      setReloading(false);
      setPicker(false);
      setPreviewAttempt((attempt) => attempt + 1);
      rememberFolder(opened.folder, opened.variant?.projectFolder);
    } finally {
      projectRequestActive.current = false;
      setPending(undefined);
    }
  }

  async function loadProject(folder: string, options?: NewProjectOptions) {
    if (projectRequestActive.current) return;
    try {
      await changeProject(() => requestProject(folder, options));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось открыть проект.");
    }
  }

  async function pickFolder(options: NewProjectOptions) {
    const dialog = new AbortController();
    folderDialog.current = dialog;
    setPending("dialog");
    setProblem("");
    try {
      const selected = await pickProjectFolder(dialog.signal);
      if (folderDialog.current === dialog && selected) {
        folderDialog.current = null;
        await loadProject(selected, options);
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
      pending={pending}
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
        render={<ActionButton intent="primary" className="w-full" />}
        aria-label="Открыть папку"
      >
        <FolderOpen aria-hidden="true" className="size-4" />
        Открыть папку
      </DialogTrigger>
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-40 m-auto flex h-fit max-h-[85svh] w-[min(36rem,calc(100vw-1.5rem))] transform-none flex-col overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-edge p-4 sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-action/20 bg-action/10 text-focus">
            <FolderOpen aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg leading-tight font-semibold tracking-tight">
              Открыть проект
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm leading-5 text-subtle">
              Выберите папку с композицией HyperFrames или пустую папку для нового ролика.
            </DialogDescription>
          </div>
          <DialogClose
            render={
              <ActionButton intent="quiet" className="size-8 min-h-8 shrink-0 px-0 text-subtle" />
            }
            aria-label="Закрыть"
          >
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>
        <div className="min-h-0 overflow-auto overscroll-contain p-4 sm:p-5">{projectPicker}</div>
      </DialogContent>
    </Dialog>
  );

  return (
    <>
      {!restoring && (
        <div inert={showStartup} className="min-h-svh bg-canvas text-ink inert:isolate">
          <header
            className={
              project
                ? "border-b border-edge bg-panel lg:sticky lg:top-0 lg:z-30"
                : "absolute inset-x-0 top-0 z-30 bg-transparent"
            }
          >
            <div className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:px-6">
              <div className="flex shrink-0 items-center">
                <img
                  src="/bestgen-wordmark.png"
                  alt="Bestgen"
                  className="studio-wordmark h-8 w-auto rounded-md"
                />
              </div>
              {project && (
                <ProjectHeader
                  project={project}
                  busy={pending === "project"}
                  onOpen={loadProject}
                  onCreate={(id, input) => changeProject(() => requestCreateVariant(id, input))}
                  onRename={async (id, name) => {
                    const details = await requestRenameVariant(id, name);
                    setProject((current) =>
                      current?.projectId === id ? { ...current, ...details } : current,
                    );
                  }}
                  onDelete={async (id) => {
                    if (id === project.projectId)
                      await changeProject(() => requestDeleteVariant(id));
                    else await requestDeleteVariant(id);
                  }}
                />
              )}
              <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-3">
                <SettingsDrawer />
                <ThemeControl />
                {project && (
                  <ExportControls
                    key={`${project.projectId}/${project.revision}`}
                    projectId={project.projectId}
                    revision={project.revision}
                  />
                )}
              </div>
            </div>
          </header>
          {!project ? (
            <main className="project-launch-page">{projectPicker}</main>
          ) : (
            <Workspace
              key={project.projectId}
              project={project}
              onUpdated={updateCurrentProject}
              previewAttempt={previewAttempt}
              folders={folders}
              openProjectAction={openProjectAction}
              refreshing={reloading || (pending === "project" && !picker)}
              reloadError={picker ? "" : problem || watchError}
              onStartupPart={markStartupPart}
              onReload={() => refresh.current?.(true)}
              onOpen={loadProject}
            />
          )}
        </div>
      )}
      <StudioLoader visible={showStartup} />
    </>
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
  onStartupPart,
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
  onStartupPart: (part: StartupPart) => void;
  onReload: () => void;
  onOpen: (folder: string) => void;
}) {
  const previewAudio = useRef({ volume: 100, muted: false });
  const [player, setPlayer] = useState<HyperframesPlayer | null>(null);
  const [openedDocument, setOpenedDocument] = useState<BriefField>();
  const [scene, setScene] = useState<SceneFocus>();

  return (
    <main className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 px-3 py-3 sm:px-5 lg:h-[max(42rem,calc(100svh-4rem-1px))] lg:grid-cols-[3.25rem_minmax(0,1fr)] lg:items-stretch lg:pl-0">
      <WorkspaceSidebar
        project={project}
        folders={folders}
        opening={refreshing}
        openProjectAction={openProjectAction}
        onOpen={onOpen}
        onOpenDocument={setOpenedDocument}
        onUpdated={onUpdated}
      />
      <Resizable
        aria-label="Ширина панелей студии"
        autoSaveId="bestgen-workspace-width"
        className="min-h-0 min-w-0 rounded-none border-0 max-lg:flex-col! max-lg:gap-3"
      >
        <ResizablePanel
          id="workspace-editing"
          minSize="27rem"
          className="min-w-0 p-0 max-lg:flex-none! lg:min-h-0"
        >
          <Resizable
            aria-label="Высота панелей монтажа"
            autoSaveId="bestgen-workspace-height"
            orientation="vertical"
            className="max-lg:gap-3 lg:h-full"
          >
            <ResizablePanel
              id="workspace-preview"
              defaultSize={70}
              minSize="15rem"
              className="flex min-w-0 flex-col p-0 max-lg:flex-none! lg:min-h-0"
            >
              <PreviewPane
                project={project}
                attempt={previewAttempt}
                onUpdated={onUpdated}
                audio={previewAudio}
                onPlayer={setPlayer}
                onStartupPart={onStartupPart}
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
            </ResizablePanel>
            <WorkspaceResizeHandle label="Изменить высоту предпросмотра и таймлайна" />
            <ResizablePanel
              id="workspace-timeline"
              minSize="11rem"
              className="min-w-0 p-0 max-lg:flex-none! lg:min-h-0"
            >
              <TimelinePanel
                onEditScene={setScene}
                project={project}
                player={player}
                onUpdated={onUpdated}
                onStartupPart={onStartupPart}
              />
            </ResizablePanel>
          </Resizable>
        </ResizablePanel>
        <WorkspaceResizeHandle label="Изменить ширину чата и монтажной области" />
        <ResizablePanel
          id="workspace-chat"
          defaultSize={28}
          minSize="17.5rem"
          className="min-w-0 p-0 max-lg:flex-none! lg:min-h-0"
        >
          <ChatPanel
            scene={scene}
            onClearScene={(target) =>
              setScene((current) => (current === target ? undefined : current))
            }
            project={project}
            onOpenDocument={setOpenedDocument}
            onUpdated={onUpdated}
            onStartupPart={onStartupPart}
          />
        </ResizablePanel>
      </Resizable>
      <ProjectDocumentDialogs
        project={project}
        opened={openedDocument}
        onClose={() => setOpenedDocument(undefined)}
        onUpdated={onUpdated}
      />
    </main>
  );
}

function WorkspaceResizeHandle({ label }: { label: string }) {
  return (
    <ResizableHandle
      aria-label={label}
      className="group relative grid shrink-0 place-items-center bg-transparent after:pointer-events-none after:col-start-1 after:row-start-1 after:bg-subtle after:opacity-30 after:transition max-lg:hidden! focus-visible:shadow-none focus-visible:after:bg-focus data-hovering:after:bg-action data-dragging:after:bg-action data-dragging:after:opacity-100 aria-[orientation=vertical]:w-3 aria-[orientation=vertical]:after:h-[calc(100%-1rem)] aria-[orientation=vertical]:after:w-px aria-[orientation=horizontal]:h-3 aria-[orientation=horizontal]:after:h-px aria-[orientation=horizontal]:after:w-[calc(100%-1rem)]"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none z-10 col-start-1 row-start-1 rounded-xs bg-subtle opacity-55 transition group-focus-visible:bg-action group-focus-visible:opacity-100 group-focus-visible:ring-2 group-focus-visible:ring-focus group-data-hovering:bg-action group-data-dragging:bg-action group-data-dragging:opacity-100 group-aria-[orientation=vertical]:h-6 group-aria-[orientation=vertical]:w-1.5 group-aria-[orientation=horizontal]:h-1.5 group-aria-[orientation=horizontal]:w-6"
      />
    </ResizableHandle>
  );
}
