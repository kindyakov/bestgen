import { A2uiSurface, type createComponentImplementation } from "@a2ui/react";
import { MessageProcessor, type SurfaceModel } from "@a2ui/web_core";
import { choicePath, commentPath, components } from "@bestgen/interactive-chat/catalog";
import {
  surfaceComponents,
  type CancelInteractiveRequest,
  type ChoiceValues,
  type InteractiveMessage,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { readCardDraft, saveCardDraft } from "./card-draft";
import { renderCatalog, SurfaceInteraction } from "./render-catalog";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;

export function InteractiveCard({
  id,
  message,
  disabled,
  onReply,
  onCancel,
  onClose,
  draftKey,
}: {
  id: string;
  message: InteractiveMessage;
  disabled: boolean;
  onReply: (reply: InteractiveRequest) => Promise<void>;
  onCancel?: (request: CancelInteractiveRequest) => Promise<void>;
  onClose?: (messageId: string) => Promise<void>;
  draftKey?: string;
}) {
  const [surface, setSurface] = useState<Surface>();
  const [broken, setBroken] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const draft = useRef<ChoiceValues | undefined>(undefined);
  const [folded, setFolded] = useState(() => Boolean(draftKey && readCardDraft(draftKey).folded));
  const contentId = useId();
  const focusStatus = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const readOnly = Boolean(message.response || message.closed);
  const delivery = message.delivery;
  const blocked = Boolean(delivery && delivery.status !== "failed");
  const statusText = message.closed ? "Закрыто" : message.response ? "Ответ отправлен" : "";
  const nodes = useMemo(() => surfaceComponents(message.messages), [message.messages]);
  const heading = nodes.find(
    ({ component, variant }) => component === "Text" && variant === "heading",
  );
  const summary = typeof heading?.text === "string" ? heading.text : "Интерактивное сообщение";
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
      const restored = !readOnly && (draftKey ? readCardDraft(draftKey).values : draft.current);
      if (rendered && restored) {
        const { choice, comment } = restored;
        if (choice && !labels.has(choice)) {
          setError("Выберите актуальный вариант карточки заново.");
        }
        rendered.dataModel
          .set(choicePath, labels.has(choice) ? choice : "")
          .set(commentPath, comment);
      }
      setSurface(rendered);
      setBroken(!rendered);
    } catch {
      setBroken(true);
    }
    return () => {
      processor.dispose();
    };
  }, [draftKey, labels, message.messages, message.surfaceId, readOnly]);

  useEffect(() => {
    if (!surface || readOnly) return;
    const { dataModel } = surface;
    const remember = () => {
      const values = {
        choice: String(dataModel.get(choicePath) ?? ""),
        comment: String(dataModel.get(commentPath) ?? ""),
      };
      draft.current = values;
      if (draftKey) saveCardDraft(draftKey, { values });
    };
    const choice = dataModel.subscribe(choicePath, remember);
    const comment = dataModel.subscribe(commentPath, remember);
    return () => {
      choice.unsubscribe();
      comment.unsubscribe();
    };
  }, [draftKey, readOnly, surface]);

  useEffect(() => {
    if (!readOnly) return;
    if (draftKey && readCardDraft(draftKey).values) saveCardDraft(draftKey, { values: undefined });
    if (surface && message.response)
      surface.dataModel
        .set(choicePath, message.response.choice)
        .set(commentPath, message.response.comment);
    if (focusStatus.current) status.current?.focus({ preventScroll: true });
  }, [draftKey, message.response, readOnly, surface]);

  useEffect(() => {
    if (!surface || disabled || readOnly || blocked) return;
    const subscription = surface.onAction.subscribe(async ({ name, context, userMessage }) => {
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
          values: { choice: context.choice, comment: context.comment },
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
  }, [blocked, disabled, id, onReply, readOnly, surface]);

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

  function toggleFold() {
    if (draftKey) saveCardDraft(draftKey, { folded: !folded });
    setFolded(!folded);
  }

  async function closeCard() {
    if (pending.current || !onClose) return;
    pending.current = true;
    focusStatus.current = true;
    setSending(true);
    setError("");
    try {
      await onClose(id);
    } catch (problem) {
      focusStatus.current = false;
      setError(problem instanceof Error ? problem.message : "Не удалось закрыть карточку.");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Интерактивное сообщение"
      data-surface-id={message.surfaceId}
      className="grid min-w-0 gap-2 text-sm leading-5 text-ink wrap-anywhere"
    >
      {draftKey && (
        <div className="flex min-w-0 items-center gap-1">
          {folded && (
            <span className="min-w-0 truncate font-medium" title={summary}>
              {summary}
            </span>
          )}
          {statusText && (
            <p
              ref={status}
              role="status"
              tabIndex={-1}
              className="shrink-0 text-xs font-semibold text-success"
            >
              {statusText}
            </p>
          )}
          <div className="ms-auto flex shrink-0 gap-1">
            <ActionButton
              intent="quiet"
              className="size-8 min-h-8 px-0"
              aria-label={folded ? "Развернуть карточку" : "Свернуть карточку"}
              aria-expanded={!folded}
              aria-controls={contentId}
              onClick={toggleFold}
            >
              {folded ? (
                <ChevronDown aria-hidden="true" size={16} />
              ) : (
                <ChevronUp aria-hidden="true" size={16} />
              )}
            </ActionButton>
            {onClose && !readOnly && (
              <ActionButton
                intent="quiet"
                className="size-8 min-h-8 px-0"
                aria-label="Закрыть карточку"
                title="Закрыть карточку"
                disabled={
                  disabled ||
                  sending ||
                  delivery?.status === "queued" ||
                  delivery?.status === "sending"
                }
                onClick={() => void closeCard()}
              >
                <X aria-hidden="true" size={16} />
              </ActionButton>
            )}
          </div>
        </div>
      )}
      {!draftKey && statusText && (
        <p ref={status} role="status" tabIndex={-1} className="text-xs font-semibold text-success">
          {statusText}
        </p>
      )}
      <div id={contentId} hidden={folded}>
        {!folded && broken && (
          <p role="alert">Не удалось показать карточку. Продолжите обсуждение текстом.</p>
        )}
        {!folded && surface && !broken && (
          <SurfaceInteraction.Provider
            value={{ disabled: disabled || sending || blocked, readOnly, labels }}
          >
            <A2uiSurface surface={surface} />
          </SurfaceInteraction.Provider>
        )}
      </div>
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
          Отправляем ответ…
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
