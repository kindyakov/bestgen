"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import {
  AudioLines,
  ArrowUpRight,
  BookOpen,
  Clapperboard,
  FileStack,
  FileText,
  Folder,
  Palette,
  X,
} from "lucide-react";
import { type ReactNode, useState, useSyncExternalStore } from "react";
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
          anchor={wide ? undefined : "[data-workspace-rail]"}
          align="start"
          sideOffset={14}
          initialFocus="content"
          className="max-h-[min(74dvh,38rem)] w-[min(20rem,calc(100vw-1.5rem))] overflow-auto overscroll-contain rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
        >
          {({ payload }) => {
            if (!payload) return null;
            const section = sections.find(({ value }) => value === payload);
            if (!section) return null;
            const Icon = section.icon;
            return (
              <>
                <header className="sticky top-0 z-10 flex min-h-11 items-center gap-2 border-b border-edge bg-panel px-3">
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                  <PopoverTitle className="mr-auto text-sm font-semibold">
                    {section.label}
                  </PopoverTitle>
                  {payload === "projects" && openProjectAction}
                  <PopoverClose
                    aria-label="Закрыть панель"
                    render={<ActionButton intent="quiet" className="size-8 min-h-8 px-0" />}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </PopoverClose>
                </header>
                {payload === "projects" && (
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
                              <span
                                className="size-1.5 shrink-0 rounded-full bg-focus"
                                aria-hidden="true"
                              />
                            )}
                          </ActionButton>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {payload === "files" && (
                  <>
                    <div className="space-y-0.5 p-1.5">
                      {documents.map(({ field, label, icon: Icon }) => (
                        <Dialog
                          key={field}
                          open={opened === field}
                          onOpenChange={(open) => setOpened(open ? field : undefined)}
                        >
                          <DialogTrigger
                            render={
                              <ActionButton
                                intent="quiet"
                                className="group w-full justify-start px-2"
                              />
                            }
                          >
                            <Icon aria-hidden="true" className="size-4 text-subtle" />{" "}
                            <span className="truncate font-mono text-xs">{field}.md</span>
                            <ArrowUpRight
                              aria-hidden="true"
                              className="ml-auto size-3.5 text-subtle group-hover:text-focus"
                            />
                          </DialogTrigger>
                          <DialogContent
                            data-studio-overlay
                            keepMounted
                            className="fixed inset-0 z-40 m-auto h-fit transform-none max-h-[90dvh] w-[min(54rem,calc(100vw-1.5rem))] max-w-none overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
                          >
                            <header className="sticky top-0 z-10 bg-panel flex items-center gap-3 border-b border-edge px-5 py-3 sm:px-8">
                              <Icon aria-hidden="true" className="size-5 text-focus" />
                              <DialogTitle className="text-lg font-semibold">{label}</DialogTitle>
                              <DialogClose
                                aria-label="Закрыть документ"
                                render={
                                  <ActionButton intent="quiet" className="ml-auto size-8 px-0" />
                                }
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
                            {field === "narration" && (
                              <div className="border-t border-edge p-4">
                                <NarrationControls project={project} onUpdated={onUpdated} />
                              </div>
                            )}
                          </DialogContent>
                        </Dialog>
                      ))}
                    </div>
                    <ProjectAssets project={project} onUpdated={onUpdated} />
                  </>
                )}
                {payload === "library" && <LibraryPanel project={project} onUpdated={onUpdated} />}
              </>
            );
          }}
        </PopoverContent>
      </Popover>
    </aside>
  );
}
