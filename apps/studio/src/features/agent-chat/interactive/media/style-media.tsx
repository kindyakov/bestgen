import { interactiveMediaKey } from "@bestgen/interactive-chat/message";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Slider, SliderControl, SliderTrack, SliderThumb } from "@ui-sdk/react/slider";
import { RangeControl } from "../surface/controls";
import { ChevronsLeftRight, ExternalLink, ImageOff, Maximize2, X } from "lucide-react";
import { type RefObject, useContext, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { interactiveMediaUrl } from "./media-url";
import { type MediaView, SurfaceInteraction } from "../surface/surface-interaction";

export function useMediaUrl(kind: "image" | "html", file: string) {
  const { chatPath, resources, snapshots } = useContext(SurfaceInteraction);
  return interactiveMediaUrl(kind, interactiveMediaKey(kind, file), chatPath, resources, snapshots);
}

function MissingMedia({ title }: { title: string }) {
  return (
    <div
      className="flex aspect-video items-center justify-center gap-2 rounded-lg border border-dashed border-edge bg-raised p-3 text-center text-xs text-subtle"
      aria-label={title}
    >
      <ImageOff className="size-4 shrink-0" aria-hidden="true" /> Макет недоступен
    </div>
  );
}

export function StyleMedia({
  title,
  kind,
  file,
  selected = false,
}: {
  title: string;
  kind: "image" | "html";
  file: string;
  selected?: boolean;
}) {
  const snapshot = useMediaUrl(kind, file);
  const { onView, selectedAssetImage } = useContext(SurfaceInteraction);
  const url = (selected && selectedAssetImage) || snapshot;
  const [failed, setFailed] = useState<string>();
  if (!url || failed === url) return <MissingMedia title={title} />;
  return (
    <figure className="min-w-0 overflow-hidden rounded-xl border border-edge bg-canvas">
      {kind === "html" ? (
        <iframe
          src={url}
          title={title}
          sandbox=""
          tabIndex={-1}
          loading="lazy"
          className="pointer-events-none block aspect-video w-full border-0 bg-white"
        />
      ) : (
        <img
          src={url}
          alt={title}
          loading="lazy"
          className="block aspect-video max-h-60 w-full object-contain"
          onError={() => setFailed(url)}
        />
      )}
      <figcaption className="flex min-w-0 items-center justify-between gap-2 px-3 py-1.5 text-[13px]">
        <span className="min-w-0 wrap-anywhere font-medium">{title}</span>
        <ActionButton
          aria-label={`Открыть ${title}`}
          intent="quiet"
          className="size-8 min-h-8! shrink-0 px-0!"
          onClick={(event) => onView?.({ kind, title, url }, event.currentTarget)}
        >
          {kind === "html" ? (
            <ExternalLink size={15} aria-hidden="true" />
          ) : (
            <Maximize2 size={15} aria-hidden="true" />
          )}
        </ActionButton>
      </figcaption>
    </figure>
  );
}

export function StyleBeforeAfter({
  before,
  after,
  label,
  split,
  onSplitChange,
}: {
  before: string;
  after: string;
  label: string;
  split: number;
  onSplitChange: (value: number) => void;
}) {
  const beforeUrl = useMediaUrl("image", before);
  const afterUrl = useMediaUrl("image", after);
  if (!beforeUrl || !afterUrl) return <MissingMedia title={label} />;
  return (
    <figure className="grid min-w-0 gap-2">
      <figcaption className="text-[13px] font-semibold">{label}</figcaption>
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-edge bg-canvas select-none">
        <img
          src={afterUrl}
          alt="После"
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full object-cover select-none"
        />
        <img
          src={beforeUrl}
          alt="До"
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full object-cover select-none"
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
        />
        <Slider
          min={0}
          max={100}
          step={1}
          value={split}
          onValueChange={onSplitChange}
          className="absolute inset-0 size-full"
        >
          <SliderControl className="size-full! cursor-ew-resize touch-pan-y p-0!">
            <SliderTrack className="relative size-full! rounded-none! bg-transparent!">
              <SliderThumb
                aria-label={label + " · Граница сравнения"}
                className="group grid h-full! w-9! cursor-ew-resize place-items-center rounded-none! border-0! bg-transparent! shadow-none!"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none relative grid size-8 place-items-center rounded-full bg-white text-black shadow-md group-hover:bg-action group-hover:text-on-action group-focus-within:outline-2 group-focus-within:outline-focus"
                >
                  <ChevronsLeftRight size={17} />
                </span>
              </SliderThumb>
            </SliderTrack>
          </SliderControl>
        </Slider>
      </div>
      <div className="flex items-center gap-3 text-xs text-subtle">
        <span>После</span>
        <RangeControl
          label={label}
          value={split}
          min={0}
          max={100}
          step={1}
          onChange={onSplitChange}
        />
        <span>До</span>
      </div>
    </figure>
  );
}

export function StyleMediaDialog({
  media,
  trigger,
  onClose,
}: {
  media: MediaView | undefined;
  trigger: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(media)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-studio-overlay
        finalFocus={() => trigger.current}
        initialFocus="[data-close-mockup]"
        className="fixed inset-0 z-[60] m-auto flex h-[min(50rem,92dvh)] w-[min(72rem,calc(100vw-1.5rem))] transform-none flex-col gap-0 overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-edge px-4 py-2">
          <DialogTitle className="min-w-0 truncate text-sm font-semibold">
            {media?.title}
          </DialogTitle>
          <DialogClose
            data-close-mockup
            aria-label="Закрыть просмотр макета"
            render={<ActionButton intent="quiet" className="size-8 min-h-8! shrink-0 px-0!" />}
          >
            <X size={17} aria-hidden="true" />
          </DialogClose>
        </header>
        {media?.kind === "html" && (
          <iframe
            src={media.url}
            title={media.title}
            sandbox=""
            className="min-h-0 flex-1 border-0 bg-white"
          />
        )}
        {media?.kind === "image" && (
          <img
            src={media.url}
            alt={media.title}
            className="min-h-0 flex-1 bg-canvas object-contain"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
