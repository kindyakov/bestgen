"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { AudioLines, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

export type ChatAudio = { file: string; label: string };

function AudioPlayer({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = player.current;
    return () => audio?.pause();
  }, []);

  return failed ? (
    <p role="alert" className="text-sm text-danger">
      Не удалось воспроизвести запись.
    </p>
  ) : (
    <audio
      ref={player}
      aria-label="Воспроизведение записи"
      className="w-full"
      controls
      preload="metadata"
      src={src}
      onError={() => setFailed(true)}
    />
  );
}

export function ChatAudioDialog({
  audio,
  project,
  generating,
  onClose,
}: {
  audio?: ChatAudio;
  project: OpenProject;
  generating: boolean;
  onClose: () => void;
}) {
  const src =
    audio && project.files.includes(audio.file)
      ? projectFileUrl(project.previewUrl, audio.file)
      : undefined;
  return (
    <Dialog open={Boolean(audio)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-40 m-auto h-fit max-h-[85dvh] w-[min(30rem,calc(100vw-1.5rem))] max-w-none transform-none overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        {audio && (
          <>
            <header className="flex items-center gap-3 border-b border-edge px-4 py-3 sm:px-5">
              <AudioLines aria-hidden="true" className="size-5 shrink-0 text-focus" />
              <DialogTitle className="min-w-0 flex-1 wrap-anywhere text-base font-semibold">
                {audio.label}
              </DialogTitle>
              <DialogClose
                aria-label="Закрыть аудиоплеер"
                render={<ActionButton intent="quiet" className="size-8 shrink-0 px-0" />}
              >
                <X aria-hidden="true" className="size-4" />
              </DialogClose>
            </header>
            <div className="space-y-3 px-4 py-4 sm:px-5">
              <DialogDescription className="wrap-anywhere font-mono text-xs text-subtle">
                {audio.file}
              </DialogDescription>
              {src ? (
                <AudioPlayer key={src} src={src} />
              ) : generating ? (
                <p role="status" className="text-sm text-subtle">
                  Ждём сохранения записи…
                </p>
              ) : (
                <p role="alert" className="text-sm text-danger">
                  Запись отсутствует в текущем варианте ролика.
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
