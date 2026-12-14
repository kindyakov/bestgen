"use client";

import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Download, Maximize, Minimize, Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { useCompositionPlayer } from "@/shared/ui/use-composition-player";
import { projectFileUrl } from "@/shared/api/projects";

const textLimit = 256 * 1024;
const failed = "Не удалось открыть файл.";
const tabClass =
  "inline-flex min-h-8 cursor-pointer items-center rounded-md border border-transparent px-2.5 text-xs font-semibold text-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus data-selected:border-edge data-selected:bg-raised data-selected:text-ink";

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

function CompositionPreview({ url }: { url: string }) {
  const { host, player, status, playing } = useCompositionPlayer(url, { interactive: true });
  return (
    <div className="relative size-full overflow-hidden rounded-lg bg-monitor">
      <span ref={host} aria-label="Предпросмотр index.html" className="absolute inset-0 block" />
      {status === "ready" ? (
        <ActionButton
          intent="quiet"
          className="absolute right-2 bottom-2 bg-panel"
          aria-label={playing ? "Приостановить превью" : "Воспроизвести превью"}
          onClick={() => {
            if (player.current?.paused) player.current.play();
            else player.current?.pause();
          }}
        >
          {playing ? (
            <Pause aria-hidden="true" className="size-4" />
          ) : (
            <Play aria-hidden="true" className="size-4" />
          )}
        </ActionButton>
      ) : (
        <p
          role={status === "error" ? "alert" : "status"}
          className="absolute inset-0 grid place-items-center text-white"
        >
          {status === "error" ? failed : "Загружаем превью…"}
        </p>
      )}
    </div>
  );
}

function HtmlFilePreview({
  source,
  compositionUrl,
  name,
  expanded,
}: {
  source: string;
  compositionUrl?: string;
  name: string;
  expanded: boolean;
}) {
  return (
    <Tabs defaultValue="preview" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center border-b border-edge px-4 py-2">
        <TabsList
          aria-label="Режим просмотра файла"
          className="inline-flex items-center gap-1 rounded-lg border border-edge bg-canvas p-0.5"
        >
          <TabsTab value="preview" className={tabClass}>
            Предпросмотр
          </TabsTab>
          <TabsTab value="code" className={tabClass}>
            Код
          </TabsTab>
        </TabsList>
      </div>
      <TabsPanel value="preview" className="min-h-0 flex-1 overflow-auto p-4">
        <div className={expanded ? "h-full" : "h-[68dvh]"}>
          {compositionUrl ? (
            <CompositionPreview key={compositionUrl} url={compositionUrl} />
          ) : (
            <iframe
              src={source}
              title={`Предпросмотр ${name}`}
              sandbox="allow-scripts"
              className="block size-full rounded-lg bg-white"
            />
          )}
        </div>
      </TabsPanel>
      <TabsPanel value="code" className="min-h-0 overflow-auto p-4">
        <TextPreview key={source} source={source} />
      </TabsPanel>
    </Tabs>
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
  if (/^(md|markdown|txt|json|yaml|yml|xml|csv|ts|tsx|js|mjs|css|log)$/.test(extension))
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
  const [expandedFile, setExpandedFile] = useState<string>();
  const identity = previewUrl.split("/").slice(0, -2).join("/") + "/" + file;
  const name = file?.split("/").at(-1) ?? "";
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  const url = file && projectFileUrl(previewUrl, file);
  const source = file === "index.html" ? `${url}?source=1` : url;
  const html = extension === "html" || extension === "htm";
  const expanded = Boolean(html && url && expandedFile === identity);
  const expandLabel = expanded ? "Свернуть окно" : "Открыть на весь экран";
  const ExpandIcon = expanded ? Minimize : Maximize;

  return (
    <Dialog
      open={Boolean(file)}
      onOpenChange={(open) => {
        if (open) return;
        setExpandedFile(undefined);
        onClose();
      }}
    >
      <DialogContent
        data-studio-overlay
        className={`fixed inset-0 z-50 m-auto flex max-w-none transform-none flex-col gap-0 overflow-hidden bg-panel p-0 text-ink shadow-2xl ${
          expanded
            ? "h-dvh max-h-none w-full rounded-none border-0"
            : "h-fit max-h-[90dvh] w-[min(48rem,calc(100vw-1.5rem))] rounded-xl border border-edge"
        }`}
      >
        {url && source && (
          <>
            <header className="flex shrink-0 items-center gap-2 border-b border-edge px-4 py-2">
              <DialogTitle className="min-w-0 flex-1 truncate text-sm font-semibold" title={file}>
                {name}
              </DialogTitle>
              {html && (
                <Tooltip delay={250}>
                  <TooltipTrigger
                    render={
                      <ActionButton
                        intent="quiet"
                        aria-label={expandLabel}
                        className="size-8 min-h-8 shrink-0 px-0"
                        onClick={() => setExpandedFile(expanded ? undefined : identity)}
                      >
                        <ExpandIcon aria-hidden="true" className="size-4" />
                      </ActionButton>
                    }
                  />
                  <TooltipContent
                    side="bottom"
                    sideOffset={8}
                    className="z-[60] rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
                  >
                    {expandLabel}
                  </TooltipContent>
                </Tooltip>
              )}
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
            {html ? (
              <HtmlFilePreview
                key={identity}
                source={source}
                compositionUrl={file === "index.html" ? url : undefined}
                name={name}
                expanded={expanded}
              />
            ) : (
              <div className="min-h-0 overflow-auto p-4">
                <FilePreview key={source} source={source} name={name} extension={extension} />
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
