import { type RefObject, useEffect, useState } from "react";

export function useChatFileDrop(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  addFiles: (files: Iterable<File>) => void,
) {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    function cancel() {
      depth = 0;
      setDragging(false);
    }
    function enter(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth++;
      if (enabled) setDragging(true);
    }
    function over(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = enabled ? "copy" : "none";
    }
    function leave(event: DragEvent) {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    }
    function drop(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      cancel();
      if (enabled && event.dataTransfer) addFiles(event.dataTransfer.files);
    }
    function preventFileNavigation(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.type === "drop") cancel();
    }
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    target.addEventListener("dragenter", enter);
    target.addEventListener("dragover", over);
    target.addEventListener("dragleave", leave);
    target.addEventListener("drop", drop);
    window.addEventListener("dragend", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      target.removeEventListener("dragenter", enter);
      target.removeEventListener("dragover", over);
      target.removeEventListener("dragleave", leave);
      target.removeEventListener("drop", drop);
      window.removeEventListener("dragend", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, [enabled, addFiles, targetRef]);
  return dragging;
}
