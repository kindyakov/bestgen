import { A2uiSurface, type createComponentImplementation } from "@a2ui/react";
import { MessageProcessor, type SurfaceModel } from "@a2ui/web_core";
import { choicePath, commentPath, components } from "@bestgen/interactive-chat/catalog";
import {
  surfaceComponents,
  type InteractiveMessage,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderCatalog, SurfaceInteraction } from "./render-catalog";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;

export function InteractiveCard({
  id,
  message,
  disabled,
  onReply,
}: {
  id: string;
  message: InteractiveMessage;
  disabled: boolean;
  onReply: (reply: InteractiveRequest) => Promise<void>;
}) {
  const [surface, setSurface] = useState<Surface>();
  const [broken, setBroken] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const focusStatus = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const readOnly = Boolean(message.response);
  const labels = useMemo(() => {
    const group = surfaceComponents(message.messages).find(
      ({ component }) => component === "RadioGroup",
    );
    const result = components.RadioGroup.schema
      .pick({ options: true })
      .safeParse({ options: group?.options });
    return new Map(
      result.success ? result.data.options.map(({ value, label }) => [value, label]) : [],
    );
  }, [message.messages]);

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
      .set(commentPath, message.response.comment);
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
          values: { choice: context.choice, comment: context.comment },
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
  }, [disabled, id, onReply, readOnly, surface]);

  return (
    <section
      aria-label="Интерактивное сообщение"
      className="grid min-w-0 gap-2 text-sm leading-5 text-ink wrap-anywhere"
    >
      {broken && <p role="alert">Не удалось показать карточку. Продолжите обсуждение текстом.</p>}
      {readOnly && (
        <p ref={status} role="status" tabIndex={-1} className="text-xs font-semibold text-success">
          Ответ отправлен
        </p>
      )}
      {surface && !broken && (
        <SurfaceInteraction.Provider value={{ disabled: disabled || sending, readOnly, labels }}>
          <A2uiSurface surface={surface} />
        </SurfaceInteraction.Provider>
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
