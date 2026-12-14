import { A2uiSurface, type createComponentImplementation } from "@a2ui/react";
import { MessageProcessor, type SurfaceModel } from "@a2ui/web_core";
import {
  animationForm,
  directionPath,
  durationPath,
  readAnimationValues,
  smoothPath,
} from "@bestgen/interactive-chat/animation";
import { choicePath, commentPath, components } from "@bestgen/interactive-chat/catalog";
import {
  surfaceComponents,
  type CancelInteractiveRequest,
  type InteractiveMessage,
  type InteractiveRequest,
  type InteractiveValues,
} from "@bestgen/interactive-chat/message";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { renderCatalog } from "./render-catalog";
import { SurfaceInteraction } from "./surface-interaction";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;

function showResponse(surface: Surface, values: InteractiveValues) {
  const model = surface.dataModel;
  if ("choice" in values) model.set(choicePath, values.choice).set(commentPath, values.comment);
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
  onCancel,
}: {
  id: string;
  message: InteractiveMessage;
  disabled: boolean;
  onReply: (reply: InteractiveRequest) => Promise<void>;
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
  const readOnly = Boolean(message.response || message.closed);
  const delivery = message.delivery;
  const blocked = Boolean(delivery && delivery.status !== "failed");
  const nodes = useMemo(() => surfaceComponents(message.messages), [message.messages]);
  const motion = useMemo(() => animationForm(nodes), [nodes]);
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
        const { choice, comment } = draft.current;
        if (choice && !labels.has(choice)) {
          setError("Выберите актуальный вариант карточки заново.");
        }
        showResponse(rendered, { choice: labels.has(choice) ? choice : "", comment });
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
          ? { choice: context.choice, comment: context.comment }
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
  }, [blocked, disabled, id, motion, onReply, readOnly, surface]);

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

  return (
    <section
      aria-label="Интерактивное сообщение"
      data-surface-id={message.surfaceId}
      className="grid min-w-0 gap-2 text-sm leading-5 text-ink wrap-anywhere"
    >
      {broken && <p role="alert">Не удалось показать карточку. Продолжите обсуждение текстом.</p>}
      {readOnly && (
        <p ref={status} role="status" tabIndex={-1} className="text-xs font-semibold text-success">
          {message.closed ? "Закрыто" : "Ответ отправлен"}
        </p>
      )}
      {surface && !broken && (
        <SurfaceInteraction.Provider
          value={{ disabled: disabled || sending || blocked, readOnly, labels, motion }}
        >
          <A2uiSurface surface={surface} />
        </SurfaceInteraction.Provider>
      )}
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
