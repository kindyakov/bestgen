"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { AudioLines, ArrowUpRight, Clapperboard, FileText, Folder, Palette, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ProjectAssets } from "../projects/project-assets";
import { LibraryPanel } from "@/features/library/library-panel";
import { NarrationControls } from "@/features/narration/narration-controls";
import { BriefPanel, briefLabels } from "@/features/video-brief/brief-panel";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

const documents = [
  { field: "scenario", label: briefLabels.scenario, icon: FileText },
  { field: "design", label: briefLabels.design, icon: Palette },
  { field: "narration", label: "Озвучка", icon: AudioLines },
] as const;
type DocumentField = (typeof documents)[number]["field"];

export function WorkspaceSidebar({
  project,
  folders,
  opening,
  openProjectAction,
  onOpen,
  onUpdated,
}: {
  project: OpenProject;
  folders: string[];
  opening: boolean;
  openProjectAction: ReactNode;
  onOpen: (folder: string) => void;
  onUpdated: (project: OpenProject) => void;
}) {
  const [opened, setOpened] = useState<DocumentField>();
  const projects = [...new Set([project.folder, ...folders])];

  return (
    <aside
      aria-label="Проекты и материалы"
      className="min-w-0 space-y-2.5 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain"
    >
      <section
        className="overflow-hidden rounded-xl border border-edge bg-panel"
        aria-labelledby="projects-heading"
      >
        <div className="flex min-h-11 items-center justify-between gap-2 border-b border-edge px-3">
          <h2 id="projects-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Folder aria-hidden="true" className="size-4 text-subtle" /> Проекты
          </h2>
          {openProjectAction}
        </div>
        <ul className="space-y-1 p-1.5">
          {projects.map((folder) => {
            const active = folder === project.folder;
            const name = active ? project.name : folder.split(/[\\/]/).at(-1) || folder;
            return (
              <li key={folder}>
                <ActionButton
                  intent="quiet"
                  aria-current={active ? "true" : undefined}
                  disabled={opening}
                  onClick={() => {
                    if (!active) onOpen(folder);
                  }}
                  title={folder}
                  className="h-auto w-full justify-start px-2 py-2 text-left aria-[current=true]:border-edge aria-[current=true]:bg-raised aria-[current=true]:text-ink"
                >
                  <Clapperboard
                    aria-hidden="true"
                    className={`size-4 shrink-0 ${active ? "text-focus" : "text-subtle"}`}
                  />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {active && (
                    <span className="size-1.5 shrink-0 rounded-full bg-focus" aria-hidden="true" />
                  )}
                </ActionButton>
              </li>
            );
          })}
        </ul>
      </section>
      <section
        aria-labelledby="documents-heading"
        className="overflow-hidden rounded-xl border border-edge bg-panel"
      >
        <h2
          id="documents-heading"
          className="flex min-h-10 items-center border-b border-edge px-3 text-sm font-semibold"
        >
          Файлы проекта
        </h2>
        <div className="space-y-0.5 p-1.5">
          {documents.map(({ field, label, icon: Icon }) => (
            <Dialog
              key={field}
              open={opened === field}
              onOpenChange={(open) => setOpened(open ? field : undefined)}
            >
              <DialogTrigger
                render={<ActionButton intent="quiet" className="group w-full justify-start px-2" />}
              >
                <Icon aria-hidden="true" className="size-4 text-subtle" />{" "}
                <span className="truncate font-mono text-xs">{field}.md</span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-auto size-3.5 text-subtle group-hover:text-focus"
                />
              </DialogTrigger>
              <DialogBackdrop className="fixed inset-0 z-40 bg-black/60" />
              <DialogContent
                keepMounted
                className="fixed inset-0 z-40 m-auto h-fit transform-none max-h-[90dvh] w-[min(54rem,calc(100vw-1.5rem))] max-w-none overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
              >
                <header className="sticky top-0 z-10 bg-panel flex items-center gap-3 border-b border-edge px-5 py-3 sm:px-8">
                  <Icon aria-hidden="true" className="size-5 text-focus" />
                  <DialogTitle className="text-lg font-semibold">{label}</DialogTitle>
                  <DialogClose
                    aria-label="Закрыть документ"
                    render={<ActionButton intent="quiet" className="ml-auto size-8 px-0" />}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </DialogClose>
                </header>
                <BriefPanel
                  projectId={project.projectId}
                  field={field}
                  revision={project.revision}
                  visible={opened === field}
                />
                {field === "narration" && opened === field && (
                  <div className="border-t border-edge p-4">
                    <NarrationControls project={project} onUpdated={onUpdated} />
                  </div>
                )}
              </DialogContent>
            </Dialog>
          ))}
        </div>
        <ProjectAssets project={project} onUpdated={onUpdated} />
      </section>
      <LibraryPanel project={project} onUpdated={onUpdated} />
    </aside>
  );
}
