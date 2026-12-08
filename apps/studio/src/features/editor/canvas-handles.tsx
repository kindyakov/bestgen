"use client";
import {
  DomEditOverlay,
  resolveDomEditSelection,
  type DomEditSelection,
} from "@bestgen/hyperframes/canvas";
import { useEffect, useState, useRef, type RefObject } from "react";
import { apiRequest } from "@/shared/api/request";
import type { OpenProject } from "@/shared/api/projects";
import type { paths } from "@/shared/api/schema.generated";
type Patch = paths["/projects/{id}/canvas"]["patch"]["requestBody"]["content"]["application/json"];
export function CanvasHandles({
  frame,
  picked,
  project,
  onUpdated,
  onError,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  picked: {
    id: string | null;
    selector: string;
    boundingBox: { x: number; y: number; width: number; height: number };
    dataAttributes: Record<string, string>;
  };
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
  onError: (error: string) => void;
}) {
  const [selection, setSelection] = useState<DomEditSelection | null>(null);
  const pending = useRef(false);
  const hfId = picked.dataAttributes["data-hf-id"];
  const geometryFrame = useRef<HTMLIFrameElement>(null);
  const { x, y, width, height } = picked.boundingBox;
  useEffect(() => {
    const surface = geometryFrame.current;
    const preview = frame.current;
    const doc = surface?.contentDocument;
    if (!surface || !preview || !doc) return;
    let active = true;
    // The composition stays opaque. The native gesture layer measures an inert box in composition pixels.
    const root = doc.createElement("main");
    root.setAttribute("data-composition-id", "selection-surface");
    const target = doc.createElement("div");
    target.id = "selection";
    target.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
    root.append(target);
    doc.body.replaceChildren(root);
    doc.body.style.margin = "0";
    function syncScale() {
      if (!surface || !preview) return;
      const width = preview.offsetWidth,
        height = preview.offsetHeight;
      root.dataset.width = String(width);
      root.dataset.height = String(height);
      root.style.cssText = `position:relative;width:${width}px;height:${height}px`;
      surface.style.width = width + "px";
      surface.style.height = height + "px";
      surface.style.transform = `scale(${preview.getBoundingClientRect().width / width})`;
    }
    syncScale();
    const observer = new ResizeObserver(syncScale);
    if (surface.parentElement) observer.observe(surface.parentElement);
    void resolveDomEditSelection(target, {
      activeCompositionPath: "index.html",
      isMasterView: true,
      skipSourceProbe: true,
      exactTarget: true,
    }).then((value) => {
      if (active && value)
        setSelection({
          ...value,
          capabilities: { ...value.capabilities, canApplyManualRotation: false, canCrop: false },
        });
    });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [frame, hfId, x, y, width, height]);
  async function commit(change: Patch["change"]) {
    if (pending.current) return;
    pending.current = true;
    onError("");
    try {
      onUpdated(
        await apiRequest<OpenProject>(`/projects/${project.projectId}/canvas`, "PATCH", {
          revision: project.revision,
          target: { id: picked.id ?? undefined, hfId },
          change,
        }),
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : "Не удалось сохранить положение.");
    } finally {
      pending.current = false;
    }
  }

  return (
    <>
      <iframe
        ref={geometryFrame}
        aria-hidden
        tabIndex={-1}
        title="Геометрия выделения"
        className="absolute left-0 top-0 origin-top-left pointer-events-none opacity-0 border-0"
      />
      {selection && (
        <DomEditOverlay
          iframeRef={geometryFrame}
          activeCompositionPath="index.html"
          selection={selection}
          hoverSelection={null}
          canvasInput="overlay"
          allowBodyDrag
          onCanvasMouseDown={() => {}}
          onCanvasPointerMove={async () => null}
          onCanvasPointerLeave={() => {}}
          onSelectionChange={() => {}}
          onBlockedMove={(_, reason) => onError(reason ?? "Перемещение этого элемента недоступно.")}
          onGroupPathOffsetCommit={() => {}}
          onRotationCommit={() => onError("Поворот пока недоступен.")}
          onPathOffsetCommit={(_, offset) => commit({ offset })}
          onBoxSizeCommit={(_, size, offset) => commit({ size, offset })}
        />
      )}
    </>
  );
}
