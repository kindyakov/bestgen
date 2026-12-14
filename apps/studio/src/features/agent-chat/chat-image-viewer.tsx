"use client";

import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { ChevronLeft, ChevronRight, Minus, Plus, Scan, X } from "lucide-react";
import {
  createContext,
  type ComponentProps,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { ActionButton } from "@/shared/ui/action-button";

export type ChatImage = { id: string; name: string; src: string };

const Gallery = createContext<{
  images: readonly ChatImage[];
  open: (id: string, trigger: HTMLElement) => void;
} | null>(null);

export function ChatImageGallery({
  images,
  children,
}: {
  images: readonly ChatImage[];
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<string>();
  const trigger = useRef<HTMLElement>(null);
  const index = images.findIndex(({ id }) => id === selected);
  const image = images[index];

  return (
    <Gallery.Provider
      value={{
        images,
        open(id, button) {
          trigger.current = button;
          setSelected(id);
        },
      }}
    >
      {children}
      <Dialog
        open={Boolean(image)}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        <DialogContent
          data-studio-overlay
          finalFocus={() => trigger.current}
          initialFocus="[data-close-image]"
          className="fixed inset-0 z-50 m-auto flex h-[min(48rem,90svh)] w-[min(70rem,calc(100vw-1.5rem))] transform-none flex-col gap-0 overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 border-b border-edge px-2 py-1.5">
            <DialogTitle
              className="min-w-0 flex-1 truncate px-1 text-sm font-semibold"
              title={image?.name}
            >
              {image?.name}
            </DialogTitle>
            {images.length > 1 && (
              <>
                <ActionButton
                  intent="quiet"
                  className={iconButton}
                  aria-label="Предыдущее изображение"
                  onClick={() =>
                    setSelected(images[(index + images.length - 1) % images.length]?.id)
                  }
                >
                  <ChevronLeft aria-hidden className="size-4" />
                </ActionButton>
                <output className="text-xs tabular-nums text-subtle">
                  {index + 1} / {images.length}
                </output>
                <ActionButton
                  intent="quiet"
                  className={iconButton}
                  aria-label="Следующее изображение"
                  onClick={() => setSelected(images[(index + 1) % images.length]?.id)}
                >
                  <ChevronRight aria-hidden className="size-4" />
                </ActionButton>
              </>
            )}
            <DialogClose
              aria-label="Закрыть изображение"
              data-close-image
              render={<ActionButton intent="quiet" className={iconButton} />}
            >
              <X aria-hidden className="size-4" />
            </DialogClose>
          </header>
          {image && <ImageStage key={image.id} image={image} />}
        </DialogContent>
      </Dialog>
    </Gallery.Provider>
  );
}

export function ChatImageTrigger({
  index,
  ...props
}: Pick<ComponentProps<typeof ActionButton>, "children" | "className" | "disabled" | "title"> & {
  index: number;
}) {
  const gallery = useContext(Gallery);
  const image = gallery?.images[index];
  if (!gallery || !image) return null;
  return (
    <ActionButton
      {...props}
      intent="quiet"
      aria-haspopup="dialog"
      aria-label={`Открыть изображение ${image.name}`}
      onClick={(event) => gallery.open(image.id, event.currentTarget)}
    >
      {props.children}
    </ActionButton>
  );
}

const iconButton = "size-8 min-h-8 shrink-0 px-0";

function ImageStage({ image }: { image: ChatImage }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const [magnification, setMagnification] = useState(1);
  const fit =
    natural && space.width > 0 && space.height > 0
      ? Math.min(1, space.width / natural.width, space.height / natural.height)
      : 1;
  const scale = fit * magnification;

  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSpace({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div
        ref={viewport}
        tabIndex={0}
        aria-label="Область изображения"
        className="min-h-0 flex-1 overflow-auto overscroll-contain bg-canvas"
      >
        {failed ? (
          <p role="alert" className="grid min-h-full place-content-center p-4 text-sm text-danger">
            Изображение недоступно.
          </p>
        ) : (
          <div className="flex min-h-full min-w-full w-max">
            {!natural && (
              <p role="status" className="m-auto p-4 text-sm text-subtle">
                Загружаем изображение…
              </p>
            )}
            <img
              src={image.src}
              alt={image.name}
              className="m-auto block max-w-none object-contain"
              style={
                natural
                  ? { width: natural.width * scale, height: natural.height * scale }
                  : { visibility: "hidden", width: 0 }
              }
              onLoad={(event) =>
                setNatural({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                })
              }
              onError={() => setFailed(true)}
            />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 border-t border-edge px-2 py-1.5">
        <ActionButton
          intent="quiet"
          className={iconButton}
          aria-label="Уменьшить изображение"
          disabled={!natural || magnification <= 0.25}
          onClick={() => setMagnification((current) => Math.max(0.25, current / 1.5))}
        >
          <Minus aria-hidden className="size-4" />
        </ActionButton>
        <output className="w-12 text-center text-xs tabular-nums text-subtle">
          {natural ? `${Math.round(scale * 100)}%` : "—"}
        </output>
        <ActionButton
          intent="quiet"
          className={iconButton}
          aria-label="Увеличить изображение"
          disabled={!natural || magnification >= 16}
          onClick={() => setMagnification((current) => Math.min(16, current * 1.5))}
        >
          <Plus aria-hidden className="size-4" />
        </ActionButton>
        <ActionButton
          intent="quiet"
          className={iconButton}
          aria-label="Вписать изображение"
          disabled={!natural || magnification === 1}
          onClick={() => setMagnification(1)}
        >
          <Scan aria-hidden className="size-4" />
        </ActionButton>
      </div>
    </>
  );
}
