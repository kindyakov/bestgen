import { A2uiSurface, type createComponentImplementation } from "@a2ui/react";
import { MessageProcessor, type SurfaceModel } from "@a2ui/web_core";
import {
  applyStyleAction,
  assetPath,
  choicePath,
  colorPath,
  commentPath,
  components,
} from "@bestgen/interactive-chat/catalog";
import {
  surfaceComponents,
  type InteractiveMessage,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Maximize2, X } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";
import { renderCatalog } from "./render-catalog";
import {
  type InteractiveResources,
  type MediaView,
  SurfaceInteraction,
} from "./surface-interaction";
import { StyleMediaDialog } from "./style-media";
import { useStyleMaterials } from "./style-materials";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;

export function InteractiveCard({
  id,
  message,
  disabled,
  onReply,
  chatPath,
  variantName,
  resources,
}: {
  id: string;
  message: InteractiveMessage;
  disabled: boolean;
  onReply: (reply: InteractiveRequest) => Promise<void>;
  chatPath?: string;
  variantName?: string;
  resources?: InteractiveResources;
}) {
  const [surface, setSurface] = useState<Surface>();
  const [broken, setBroken] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const focusStatus = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [media, setMedia] = useState<MediaView>();
  const mediaTrigger = useRef<HTMLElement>(null);
  const readOnly = Boolean(message.response);
  const nodes = useMemo(() => surfaceComponents(message.messages), [message.messages]);
  const rich = nodes.some(({ component }) =>
    ["Grid", "Image", "HtmlPreview", "BeforeAfter", "ApplyStyle"].includes(component),
  );
  const hasAssets = nodes.some(({ component }) => component === "AssetPicker");
  const { libraryFolder, ...materials } = useStyleMaterials(
    hasAssets ? chatPath : undefined,
    surface?.dataModel,
    readOnly,
    resources?.assets,
  );
  const labels = useMemo(() => {
    const group = nodes.find(({ component }) => component === "RadioGroup");
    const result = components.RadioGroup.schema
      .pick({ options: true })
      .safeParse({ options: group?.options });
    return new Map(
      result.success ? result.data.options.map(({ value, label }) => [value, label]) : [],
    );
  }, [nodes]);

  useEffect(() => {
    const processor = new MessageProcessor([renderCatalog]);
    try {
      processor.processMessages(message.messages);
      const rendered = processor.getSurface(message.surfaceId);
      setSurface(rendered);
      setBroken(!rendered);
    } catch {
      setBroken(true);
    }
    return () => processor.dispose();
  }, [message.messages, message.surfaceId]);

  useEffect(() => {
    if (!surface || !message.response) return;
    surface.dataModel
      .set(choicePath, message.response.choice)
      .set(commentPath, message.response.comment)
      .set(colorPath, message.response.color)
      .set(assetPath, message.response.asset);
    if (focusStatus.current) status.current?.focus({ preventScroll: true });
  }, [message.response, surface]);

  useEffect(() => {
    if (!surface || disabled || readOnly) return;
    const subscription = surface.onAction.subscribe(async ({ name, context }) => {
      if (
        pending.current ||
        typeof context.choice !== "string" ||
        typeof context.comment !== "string"
      )
        return;
      pending.current = true;
      focusStatus.current = true;
      setSending(true);
      setError("");
      try {
        await onReply({
          messageId: id,
          action: name,
          values: {
            choice: context.choice,
            comment: context.comment,
            ...(typeof context.color === "string" && context.color && { color: context.color }),
            ...(typeof context.asset === "string" && context.asset && { asset: context.asset }),
          },
          ...(libraryFolder && { libraryFolder }),
        });
      } catch (problem) {
        focusStatus.current = false;
        setError(problem instanceof Error ? problem.message : "Не удалось отправить ответ.");
      } finally {
        pending.current = false;
        setSending(false);
      }
    });
    return () => subscription.unsubscribe();
  }, [disabled, id, libraryFolder, onReply, readOnly, surface]);

  const content = (
    <>
      {readOnly && (
        <p ref={status} role="status" tabIndex={-1} className="text-xs font-semibold text-success">
          {message.responseAction === applyStyleAction ? "Стиль применён" : "Ответ отправлен"}
        </p>
      )}
      {surface && !broken && <A2uiSurface surface={surface} />}
      {sending && (
        <p role="status" className="text-xs text-subtle">
          Сохраняем ответ…
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </>
  );

  return (
    <section
      aria-label="Интерактивное сообщение"
      className="grid min-w-0 gap-2 text-sm leading-5 text-ink wrap-anywhere"
    >
      {broken && <p role="alert">Не удалось показать карточку. Продолжите обсуждение текстом.</p>}
      <SurfaceInteraction.Provider
        value={{
          disabled: disabled || sending,
          readOnly,
          rich,
          labels,
          variantName,
          chatPath,
          resources,
          ...materials,
          snapshots: message.snapshots,
          responseAssetLabel: message.responseAssetLabel,
          onView(view, trigger) {
            mediaTrigger.current = trigger;
            setMedia(view);
          },
        }}
      >
        {rich && surface && !broken ? (
          <Dialog open={expanded} onOpenChange={setExpanded}>
            <DialogTrigger
              aria-label="Развернуть интерактивное сообщение"
              render={<ActionButton intent="quiet" className="ml-auto h-8 gap-1.5 px-2 text-xs" />}
            >
              <Maximize2 size={14} aria-hidden="true" /> Развернуть
            </DialogTrigger>
            {!expanded && content}
            <DialogContent
              data-studio-overlay
              className="fixed inset-0 z-50 m-auto grid h-fit max-h-[92dvh] w-[min(74rem,calc(100vw-1.5rem))] max-w-none transform-none grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
            >
              <header className="flex items-center justify-between gap-3 border-b border-edge px-4 py-2">
                <DialogTitle className="text-sm font-semibold">Интерактивное сообщение</DialogTitle>
                <DialogClose
                  aria-label="Закрыть интерактивное сообщение"
                  render={<ActionButton intent="quiet" className="size-8 shrink-0 px-0" />}
                >
                  <X size={17} aria-hidden="true" />
                </DialogClose>
              </header>
              <div className="grid min-h-0 gap-2 overflow-auto p-3 sm:p-5">
                {expanded && content}
              </div>
            </DialogContent>
          </Dialog>
        ) : (
          content
        )}
        {rich && (
          <StyleMediaDialog
            media={media}
            trigger={mediaTrigger}
            onClose={() => setMedia(undefined)}
          />
        )}
      </SurfaceInteraction.Provider>
    </section>
  );
}
