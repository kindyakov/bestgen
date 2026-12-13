"use client";

import { createTabsController } from "@ui-sdk/react/tabs";
import { useState } from "react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { AudioLines, FileText, Palette, X } from "lucide-react";
import { NarrationControls } from "@/features/narration/narration-controls";
import { BriefPanel, briefLabels } from "@/features/video-brief/brief-panel";
import type { BriefField } from "@/shared/api/brief";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

export const projectDocuments = [
  { field: "scenario", label: briefLabels.scenario, icon: FileText },
  { field: "design", label: briefLabels.design, icon: Palette },
  { field: "narration", label: "Озвучка", icon: AudioLines },
] as const;

export function ProjectDocumentDialogs({
  project,
  opened,
  onClose,
  onUpdated,
}: {
  project: OpenProject;
  opened?: BriefField;
  onClose: () => void;
  onUpdated: (project: OpenProject) => void;
}) {
  const [narrationTabs] = useState(() => createTabsController());
  return projectDocuments.map(({ field, label, icon: Icon }) => {
    const visible = opened === field;
    return (
      <Dialog key={field} open={visible} onOpenChange={(open) => !open && onClose()}>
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
              render={<ActionButton intent="quiet" className="ml-auto size-8 px-0" />}
            >
              <X aria-hidden="true" className="size-4" />
            </DialogClose>
          </header>
          {field !== "narration" ? (
            <BriefPanel
              projectId={project.projectId}
              field={field}
              revision={project.revision}
              visible={visible}
            />
          ) : (
            <NarrationControls
              renderDocument={(fragments, onDirty) => (
                <BriefPanel
                  controller={narrationTabs}
                  projectId={project.projectId}
                  field={field}
                  revision={project.revision}
                  visible={visible}
                  fragments={fragments}
                  onDirty={onDirty}
                />
              )}

              showFragments={() => {
                narrationTabs.select("fragments");
                narrationTabs.focus();
              }}
              editText={() => {
                narrationTabs.select("edit");
                narrationTabs.focus();
              }}
              key={project.projectId}
              visible={visible}
              project={project}
              onUpdated={() => onUpdated(project)}
            />
          )}
        </DialogContent>
      </Dialog>
    );
  });
}
