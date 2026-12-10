"use client";

import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { BookOpen, Check, ChevronRight, Clapperboard, FileStack, Folder, X } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";
import { ProjectAssets } from "../projects/project-assets";
import { LibraryPanel } from "@/features/library/library-panel";
import type { BriefField } from "@/shared/api/brief";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { projectDocuments } from "./project-document-dialogs";

const sections = [
  { value: "projects", label: "Проекты", icon: Folder },
  { value: "library", label: "Библиотека", icon: BookOpen },
  { value: "files", label: "Файлы проекта", icon: FileStack },
] as const;
type SidebarSection = (typeof sections)[number]["value"];
const wideWorkspace = "(min-width: 64rem)";

function subscribeToWidth(listener: () => void) {
  const query = window.matchMedia(wideWorkspace);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function WorkspaceSidebar({
  project,
  folders,
  opening,
  openProjectAction,
  onOpen,
  onOpenDocument,
  onUpdated,
}: {
  project: OpenProject;
  folders: string[];
  opening: boolean;
  openProjectAction: ReactNode;
  onOpen: (folder: string) => void;
  onOpenDocument: (field: BriefField) => void;
  onUpdated: (project: OpenProject) => void;
}) {
  const projectFolder = project.variant?.projectFolder ?? project.folder;
  const projects = [...new Set([projectFolder, ...folders])];
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(wideWorkspace).matches,
    () => false,
  );

  return (
    <aside
      aria-label="Проекты и материалы"
      data-workspace-sidebar
      className="relative min-w-0 rounded-xl border border-edge bg-panel md:col-span-2 lg:col-span-1 lg:sticky lg:top-[65px] lg:-my-3 lg:h-[calc(100dvh-65px)] lg:rounded-none lg:border-y-0 lg:border-l-0"
    >
      <Popover>
        <div data-workspace-rail className="flex gap-1 p-1.5 lg:flex-col lg:items-center lg:py-3">
          {sections.map(({ value, label, icon: Icon }) => (
            <Tooltip key={value} delay={250}>
              <TooltipTrigger
                aria-label={label}
                render={
                  <PopoverTrigger
                    payload={value}
                    render={
                      <ActionButton
                        intent="quiet"
                        className="size-9 shrink-0 px-0 text-subtle aria-expanded:border-action/30 aria-expanded:bg-action/12 aria-expanded:text-focus"
                      />
                    }
                  />
                }
              >
                <Icon aria-hidden="true" className="size-[1.05rem]" />
              </TooltipTrigger>
              <TooltipContent
                side={wide ? "right" : "bottom"}
                sideOffset={8}
                className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
              >
                {label}
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
        <PopoverContent<SidebarSection>
          data-studio-overlay="sidebar"
          side={wide ? "right" : "bottom"}
          anchor="[data-workspace-rail]"
          align="start"
          alignOffset={wide ? 12 : 0}
          sideOffset={8}
          initialFocus="content"
          className="flex max-h-[min(74dvh,38rem)] w-[min(21rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
        >
          {({ payload }) => {
            if (!payload) return null;
            const section = sections.find(({ value }) => value === payload);
            if (!section) return null;
            const Icon = section.icon;
            return (
              <>
                <header className="flex shrink-0 items-center gap-2.5 border-b border-edge px-3 py-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-action/20 bg-action/10 text-focus">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <PopoverTitle className="mr-auto min-w-0 text-sm font-semibold">
                    {section.label}
                  </PopoverTitle>
                  <PopoverClose
                    aria-label="Закрыть панель"
                    render={
                      <ActionButton intent="quiet" className="size-8 min-h-8 px-0 text-subtle" />
                    }
                  >
                    <X aria-hidden="true" className="size-4" />
                  </PopoverClose>
                </header>
                <div key={payload} className="min-h-0 overflow-auto overscroll-contain">
                  {payload === "projects" && (
                    <ul className="space-y-1 p-2">
                      {projects.map((folder) => {
                        const active = folder === projectFolder;
                        const name = active
                          ? (project.variant?.projectName ?? project.name)
                          : folder.split(/[\\/]/).at(-1) || folder;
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
                              className="h-auto w-full justify-start gap-2.5 px-2 py-1.5 text-left aria-[current=true]:border-action/25 aria-[current=true]:bg-action/8"
                            >
                              <span
                                className={`grid size-8 shrink-0 place-items-center rounded-md ${active ? "bg-action/12 text-focus" : "bg-raised text-subtle"}`}
                              >
                                <Clapperboard aria-hidden="true" className="size-4" />
                              </span>
                              <span className="grid min-w-0 flex-1 gap-0.5">
                                <span className="truncate text-sm">{name}</span>
                                <span
                                  className="truncate text-xs font-normal text-subtle"
                                  dir="auto"
                                >
                                  {folder}
                                </span>
                              </span>
                              {active && (
                                <Check aria-hidden="true" className="size-4 shrink-0 text-focus" />
                              )}
                            </ActionButton>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {payload === "files" && (
                    <>
                      <div className="space-y-0.5 px-2 pt-2">
                        {projectDocuments.map(({ field, icon: Icon }) => (
                          <ActionButton
                            key={field}
                            intent="quiet"
                            aria-haspopup="dialog"
                            className="group w-full justify-start gap-2.5 px-2"
                            onClick={() => onOpenDocument(field)}
                          >
                            <Icon aria-hidden="true" className="size-4 text-subtle" />
                            <span className="truncate font-mono text-xs">{field}.md</span>
                            <ChevronRight
                              aria-hidden="true"
                              className="ml-auto size-3.5 text-subtle group-hover:text-focus"
                            />
                          </ActionButton>
                        ))}
                      </div>
                      <ProjectAssets project={project} onUpdated={onUpdated} />
                    </>
                  )}
                  {payload === "library" && (
                    <LibraryPanel project={project} onUpdated={onUpdated} />
                  )}
                </div>
                {payload === "projects" && (
                  <footer className="shrink-0 border-t border-edge p-2.5">
                    {openProjectAction}
                  </footer>
                )}
              </>
            );
          }}
        </PopoverContent>
      </Popover>
    </aside>
  );
}
