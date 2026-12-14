import { A2uiSurface, type createComponentImplementation } from "@a2ui/react";
import { MessageProcessor, type SurfaceModel } from "@a2ui/web_core";
import {
  animationForm,
  directionPath,
  durationPath,
  readAnimationValues,
  smoothPath,
} from "@bestgen/interactive-chat/animation";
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
  type CancelInteractiveRequest,
  type InteractiveMessage,
  type InteractiveRequest,
  type InteractiveValues,
} from "@bestgen/interactive-chat/message";
import { voiceSamplesIn, voiceSnapshotKey } from "@bestgen/interactive-chat/voice";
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
import { interactiveMediaUrl } from "./media-url";
import {
  type InteractiveResources,
  type MediaView,
  SurfaceInteraction,
} from "./surface-interaction";
import { StyleMediaDialog } from "./style-media";
import { useStyleMaterials } from "./style-materials";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;

function showResponse(surface: Surface, values: InteractiveValues) {
  const model = surface.dataModel;
  if ("choice" in values)
    model
      .set(choicePath, values.choice)
      .set(commentPath, values.comment)
      .set(colorPath, values.color)
      .set(assetPath, values.asset);
  else
    model
      .set(durationPath, values.duration)
      .set(directionPath, values.direction)
      .set(smoothPath, values.smooth);
}

export function InteractiveCard({
  id,
  message,
  disabled,
  onReply,
  chatPath,
  variantName,
  resources,
  busy,
  onCancel,
}: {
  id: string;
  message: InteractiveMessage;
  disabled: boolean;
  onReply: (reply: InteractiveRequest) => Promise<void>;
  chatPath?: string;
  variantName?: string;
  resources?: InteractiveResources;
  busy?: boolean;
  onCancel?: (request: CancelInteractiveRequest) => Promise<void>;
}) {
  const [surface, setSurface] = useState<Surface>();
  const [broken, setBroken] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const draft = useRef<InteractiveValues | undefined>(undefined);
  const focusStatus = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [media, setMedia] = useState<MediaView>();
  const [failedAudio, setFailedAudio] = useState<ReadonlySet<string>>(() => new Set());
  const playingVoice = useRef<HTMLAudioElement>(null);
  const mediaTrigger = useRef<HTMLElement>(null);
  const readOnly = Boolean(message.response || message.closed);
  const delivery = message.delivery;
  const blocked = Boolean(delivery && delivery.status !== "failed");
  const nodes = useMemo(() => surfaceComponents(message.messages), [message.messages]);
  const motion = useMemo(() => animationForm(nodes), [nodes]);
  const voices = useMemo(() => {
    const samples = voiceSamplesIn(nodes);
    if (!samples.length) return;
    return new Map(
      samples.map((voice) => {
        const url = interactiveMediaUrl(
          "audio",
          voiceSnapshotKey(voice),
          chatPath,
          resources,
          message.snapshots,
        );
        return [voice.sample, { voice, url: url && !failedAudio.has(url) ? url : undefined }];
      }),
    );
  }, [chatPath, failedAudio, message.snapshots, nodes, resources]);
  const rich = nodes.some(({ component }) =>
    ["Grid", "Image", "HtmlPreview", "BeforeAfter", "ApplyStyle", "Audio"].includes(component),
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
      if (rendered && motion && draft.current && "duration" in draft.current) {
        try {
          showResponse(rendered, motion.validate(draft.current).values);
        } catch {
          setError("Параметры анимации изменились. Проверьте новые значения.");
        }
      } else if (rendered && !motion && draft.current && "choice" in draft.current) {
        const { choice, comment, color, asset } = draft.current;
        if (choice && !labels.has(choice)) {
          setError("Выберите актуальный вариант карточки заново.");
        }
        rendered.dataModel
          .set(choicePath, labels.has(choice) ? choice : "")
          .set(commentPath, comment);
        if (color && rendered.dataModel.get(colorPath) !== undefined)
          rendered.dataModel.set(colorPath, color);
        if (asset && rendered.dataModel.get(assetPath) !== undefined)
          rendered.dataModel.set(assetPath, asset);
      }
      setSurface(rendered);
      setBroken(!rendered);
    } catch {
      setBroken(true);
    }
    return () => {
      const current = processor.getSurface(message.surfaceId);
      if (current)
        draft.current = motion
          ? readAnimationValues(current.dataModel.get("/"))
          : {
              choice: String(current.dataModel.get(choicePath) ?? ""),
              comment: String(current.dataModel.get(commentPath) ?? ""),
              color: current.dataModel.get<string | undefined>(colorPath),
              asset: current.dataModel.get<string | undefined>(assetPath),
            };
      processor.dispose();
    };
  }, [labels, message.messages, message.surfaceId, motion]);

  useEffect(() => {
    if (!surface || !message.response) return;
    showResponse(surface, message.response);
    if (focusStatus.current) status.current?.focus({ preventScroll: true });
  }, [message.response, surface]);

  useEffect(() => {
    if (!surface || disabled || readOnly || blocked) return;
    const subscription = surface.onAction.subscribe(async ({ name, context, userMessage }) => {
      const values = motion
        ? readAnimationValues(context)
        : typeof context.choice === "string" && typeof context.comment === "string"
          ? {
              choice: context.choice,
              comment: context.comment,
              ...(typeof context.color === "string" && context.color && { color: context.color }),
              ...(typeof context.asset === "string" && context.asset && { asset: context.asset }),
            }
          : undefined;
      if (pending.current || !values) return;
      pending.current = true;
      focusStatus.current = true;
      setSending(true);
      setError("");
      try {
        await onReply({
          messageId: id,
          action: name,
          values,
          ...(libraryFolder && { libraryFolder }),
          shownText: userMessage,
          submissionId: crypto.randomUUID(),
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
  }, [blocked, disabled, id, libraryFolder, motion, onReply, readOnly, surface]);

  async function cancelDelivery(deliveryId: string) {
    if (pending.current || !onCancel) return;
    pending.current = true;
    setSending(true);
    setError("");
    try {
      await onCancel({ messageId: id, deliveryId });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось отменить поручение.");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  const content = (
    <>
      {readOnly && (
        <p ref={status} role="status" tabIndex={-1} className="text-xs font-semibold text-success">
          {message.closed
            ? "Закрыто"
            : message.responseAction === applyStyleAction
              ? "Стиль применён"
              : "Ответ отправлен"}
        </p>
      )}
      {surface && !broken && <A2uiSurface surface={surface} />}
      {delivery?.status === "queued" && (
        <div className="grid gap-1 border-t border-edge pt-2">
          <p role="status" className="text-xs font-medium">
            В очереди
          </p>
          <p className="whitespace-pre-wrap text-xs text-subtle">{delivery.text}</p>
          {onCancel && (
            <ActionButton
              data-cancel-interactive
              className="w-fit"
              disabled={disabled || sending}
              onClick={() => void cancelDelivery(delivery.id)}
            >
              Отменить поручение
            </ActionButton>
          )}
        </div>
      )}
      {delivery?.status === "sending" && (
        <p role="status" className="text-xs text-subtle">
          Уточняем текущий запрос…
        </p>
      )}
      {delivery?.status === "unknown" && (
        <p role="alert" className="text-danger">
          Доставка уточнения не подтверждена. Проверьте ответ Codex.
        </p>
      )}
      {delivery?.status === "failed" && (
        <p role="alert" className="text-danger">
          {delivery.text}
        </p>
      )}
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
      data-surface-id={message.surfaceId}
      className="grid min-w-0 gap-2 text-sm leading-5 text-ink wrap-anywhere"
    >
      {broken && <p role="alert">Не удалось показать карточку. Продолжите обсуждение текстом.</p>}
      <SurfaceInteraction.Provider
        value={{
          disabled: disabled || sending || blocked,
          busy,
          readOnly,
          rich,
          labels,
          voices,
          onVoicePlaying(audio) {
            if (playingVoice.current !== audio) playingVoice.current?.pause();
            playingVoice.current = audio;
          },
          onVoiceError(url) {
            setFailedAudio((previous) =>
              previous.has(url) ? previous : new Set([...previous, url]),
            );
          },
          motion,
          variantName,
          chatPath,
          resources,
          ...materials,
          snapshots: message.snapshots,
          responseAssetLabel: message.responseAssetLabel,
          responseAction: message.responseAction,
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
