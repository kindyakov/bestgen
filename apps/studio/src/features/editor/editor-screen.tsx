"use client";

import type { HyperframesPlayer } from "@bestgen/hyperframes/player";

import { CircleAlert, FolderOpen, LoaderCircle, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ProjectPicker } from "@/features/projects/project-picker";
import { ChatPanel } from "@/features/agent-chat/chat-panel";
import { NarrationControls } from "@/features/narration/narration-controls";
import { LibraryPanel } from "@/features/library/library-panel";
import { ExportControls } from "@/features/exports/export-controls";
import { BriefPanel, briefLabels } from "@/features/video-brief/brief-panel";
import type { BriefField } from "@/shared/api/brief";
import { pickProjectFolder, requestProject, type OpenProject } from "@/shared/api/projects";
import { ThemeControl } from "@/shared/theme/theme-control";
import { ActionButton } from "@/shared/ui/action-button";
import dynamic from "next/dynamic";

const TimelinePanel = dynamic(
  () => import("./timeline/timeline-panel").then((value) => value.TimelinePanel),
  { ssr: false },
);

const PreviewPane = dynamic(() => import("./preview-pane").then((value) => value.PreviewPane), {
  ssr: false,
});

const recentKey = "bestgen.recent-projects";

export function EditorScreen() {
  const [project, setProject] = useState<OpenProject>();
  const [folders, setFolders] = useState<string[]>([]);
  const [picker, setPicker] = useState(true);
  const [pending, setPending] = useState<"dialog" | "project">();
  const [problem, setProblem] = useState("");
  const resumeAt = useRef(0);
  const resumePick = useRef<{ hfId?: string; id: string | null; properties: boolean } | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [brief, setBrief] = useState<BriefField>();
  const [player, setPlayer] = useState<HyperframesPlayer | null>(null);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
      if (Array.isArray(stored)) setFolders(stored.filter((entry) => typeof entry === "string"));
    } catch {
      /* Older or invalid local entries can be ignored. */
    }
  }, []);

  async function loadProject(folder?: string) {
    setPending(folder ? "project" : "dialog");
    setProblem("");
    try {
      const selected = folder ?? (await pickProjectFolder());
      if (!selected) return;
      setPending("project");
      const opened = await requestProject(selected);
      resumeAt.current = 0;
      resumePick.current = null;
      setProject(opened);
      setPicker(false);
      setPreviewAttempt((attempt) => attempt + 1);
      const recent = [opened.folder, ...folders.filter((item) => item !== opened.folder)].slice(
        0,
        6,
      );
      setFolders(recent);
      localStorage.setItem(recentKey, JSON.stringify(recent));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось открыть проект.");
    } finally {
      setPending(undefined);
    }
  }

  const ProjectIcon = picker ? X : FolderOpen;

  return (
    <div className="min-h-svh bg-canvas text-ink">
      <header className="bg-panel px-5 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[96rem] flex-wrap items-center gap-3">
          <h1 className="mr-auto text-2xl font-bold tracking-tight">Bestgen</h1>
          {project && (
            <ActionButton
              disabled={Boolean(pending)}
              aria-expanded={picker}
              onClick={() => setPicker(!picker)}
            >
              <ProjectIcon aria-hidden="true" className="size-4" />
              {picker ? "Закрыть список" : "Другой проект"}
            </ActionButton>
          )}
          <ThemeControl />
        </div>
      </header>
      <main className="mx-auto max-w-[96rem] space-y-4 px-5 py-6 sm:px-8">
        {picker && (
          <div className={project ? undefined : "mx-auto mt-8 max-w-2xl sm:mt-16"}>
            <ProjectPicker
              folders={folders}
              pending={Boolean(pending)}
              onOpen={loadProject}
              onChoose={() => loadProject()}
            />
          </div>
        )}
        {pending && (
          <p
            role="status"
            className="mx-auto flex max-w-2xl items-center gap-2 text-sm text-subtle"
          >
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            {pending === "dialog"
              ? "Выберите папку в диалоге Windows…"
              : "Подготавливаем композицию…"}
          </p>
        )}
        {problem && (
          <p
            role="alert"
            className="mx-auto flex max-w-2xl items-start gap-2 rounded-lg bg-panel px-4 py-3 text-danger"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {problem}
          </p>
        )}
        {project && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="mr-auto min-w-0">
                <h2 className="text-2xl font-semibold tracking-tight wrap-anywhere">
                  {project.name}
                </h2>
                <p className="text-sm text-subtle wrap-anywhere">{project.folder}</p>
              </div>
              <ActionButton disabled={Boolean(pending)} onClick={() => loadProject(project.folder)}>
                <RefreshCw aria-hidden="true" className="size-4" />
                Обновить превью
              </ActionButton>
              <ExportControls
                key={`${project.projectId}/${project.revision}`}
                projectId={project.projectId}
                revision={project.revision}
              />
            </div>
            <nav className="flex flex-wrap gap-2" aria-label="Разделы проекта">
              <ActionButton
                intent={!brief ? "primary" : "quiet"}
                aria-pressed={!brief}
                onClick={() => setBrief(undefined)}
              >
                Монтаж
              </ActionButton>
              {(Object.keys(briefLabels) as BriefField[]).map((field) => (
                <ActionButton
                  key={field}
                  intent={brief === field ? "primary" : "quiet"}
                  aria-pressed={brief === field}
                  onClick={() => setBrief(field)}
                >
                  {briefLabels[field]}
                </ActionButton>
              ))}
            </nav>
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
              <div className="min-w-0">
                {(Object.keys(briefLabels) as BriefField[]).map((field) => (
                  <div key={`${project.projectId}/${field}`} hidden={brief !== field}>
                    <BriefPanel
                      projectId={project.projectId}
                      field={field}
                      revision={project.revision}
                      visible={brief === field}
                    />
                  </div>
                ))}
                {!brief && (
                  <PreviewPane
                    key={`${project.projectId}/${project.revision}/${previewAttempt}`}
                    project={project}
                    onUpdated={setProject}
                    resumeAt={resumeAt}
                    resumePick={resumePick}
                    onPlayer={setPlayer}
                  />
                )}
              </div>
              <ChatPanel key={project.projectId} project={project} onUpdated={setProject} />
            </div>
            {!brief && <TimelinePanel project={project} player={player} onUpdated={setProject} />}
            <NarrationControls key={project.projectId} project={project} onUpdated={setProject} />
            <LibraryPanel
              key={`library/${project.projectId}`}
              project={project}
              onUpdated={setProject}
            />
          </>
        )}
      </main>
    </div>
  );
}
