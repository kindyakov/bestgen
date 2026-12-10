"use client";

import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { projectFileUrl } from "@/shared/api/projects";

const textLimit = 256 * 1024;
const failed = "Не удалось открыть файл.";

function TextPreview({ source }: { source: string }) {
  const [result, setResult] = useState<{ text: string; truncated: boolean } | null>();
  useEffect(() => {
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetch(source, { signal: request.signal });
        if (!response.ok || !response.body) throw new Error(failed);
        const reader = response.body.getReader();
        const buffer = new Uint8Array(textLimit + 1);
        let length = 0;
        try {
          while (length < buffer.length) {
            const { value, done } = await reader.read();
            if (done) break;
            const chunk = value.subarray(0, buffer.length - length);
            buffer.set(chunk, length);
            length += chunk.length;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        if (!request.signal.aborted) {
          setResult({
            text: new TextDecoder().decode(buffer.subarray(0, Math.min(length, textLimit))),
            truncated: length > textLimit,
          });
        }
      } catch {
        if (!request.signal.aborted) setResult(null);
      }
    })();
    return () => request.abort();
  }, [source]);

  if (result === undefined) return <p role="status">Загружаем файл…</p>;
  if (!result)
    return (
      <p role="alert" className="text-danger">
        {failed}
      </p>
    );
  return (
    <>
      <pre className="overflow-auto rounded-lg bg-canvas p-4 text-xs leading-5 text-ink">
        {result.text || "Файл пуст."}
      </pre>
      {result.truncated && <p className="mt-2 text-sm text-subtle">Показано начало файла.</p>}
    </>
  );
}

function FilePreview({
  source,
  name,
  extension,
}: {
  source: string;
  name: string;
  extension: string;
}) {
  const [error, setError] = useState(false);
  const onError = () => setError(true);
  if (error)
    return (
      <p role="alert" className="text-sm text-danger">
        {failed}
      </p>
    );
  if (/^(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/.test(extension))
    return (
      <img
        src={source}
        alt={name}
        onError={onError}
        className="mx-auto block max-h-[68dvh] max-w-full rounded-lg object-contain"
      />
    );
  if (/^(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(extension))
    return (
      <audio
        aria-label={`Воспроизвести ${name}`}
        src={source}
        onError={onError}
        className="w-full"
        controls
        preload="metadata"
      />
    );
  if (/^(mp4|webm|m4v|mov|ogv)$/.test(extension))
    return (
      <video
        aria-label={`Воспроизвести ${name}`}
        src={source}
        onError={onError}
        className="mx-auto block max-h-[68dvh] max-w-full rounded-lg bg-monitor"
        controls
        preload="metadata"
        playsInline
      />
    );
  if (/^(md|markdown|txt|json|yaml|yml|xml|csv|ts|tsx|js|mjs|css|html|htm|log)$/.test(extension))
    return <TextPreview source={source} />;
  return (
    <p className="text-sm text-subtle">
      Этот формат можно скачать и открыть в подходящей программе.
    </p>
  );
}

export function ProjectFileDialog({
  file,
  previewUrl,
  onClose,
}: {
  file?: string;
  previewUrl: string;
  onClose: () => void;
}) {
  const name = file?.split("/").at(-1) ?? "";
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  const source =
    file && projectFileUrl(previewUrl, file) + (file === "index.html" ? "?source=1" : "");

  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-50 m-auto flex h-fit max-h-[90dvh] w-[min(48rem,calc(100vw-1.5rem))] max-w-none transform-none flex-col overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        {source && (
          <>
            <header className="flex shrink-0 items-center gap-2 border-b border-edge px-4 py-2">
              <DialogTitle className="min-w-0 flex-1 truncate text-sm font-semibold" title={file}>
                {name}
              </DialogTitle>
              <ActionButton
                intent="quiet"
                aria-label="Скачать файл"
                className="size-8 min-h-8 shrink-0 px-0"
                render={<a href={source} download={name} title="Скачать файл" />}
              >
                <Download aria-hidden="true" className="size-4" />
              </ActionButton>
              <DialogClose
                aria-label="Закрыть файл"
                render={<ActionButton intent="quiet" className="size-8 min-h-8 shrink-0 px-0" />}
              >
                <X aria-hidden="true" className="size-4" />
              </DialogClose>
            </header>
            <div className="min-h-0 overflow-auto p-4">
              <FilePreview key={source} source={source} name={name} extension={extension} />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
