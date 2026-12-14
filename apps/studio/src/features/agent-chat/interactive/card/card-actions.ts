import type { createComponentImplementation } from "@a2ui/react";
import type { SurfaceModel } from "@a2ui/web_core";
import { readAnimationValues } from "@bestgen/interactive-chat/animation";
import type {
  CancelInteractiveRequest,
  InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { reviewValues } from "@bestgen/interactive-chat/review";
import { readStoryboardValues } from "@bestgen/interactive-chat/storyboard";
import { useEffect, useRef, useState } from "react";

type Surface = SurfaceModel<ReturnType<typeof createComponentImplementation>>;
type ReplyKind = "choice" | "storyboard" | "review" | "animation";

function readValues(kind: ReplyKind, context: Record<string, unknown>) {
  if (kind === "storyboard") return readStoryboardValues(context);
  if (kind === "review") return reviewValues.safeParse(context).data;
  if (kind === "animation") return readAnimationValues(context);
  const { choice, comment, color, asset } = context;
  if (typeof choice !== "string" || typeof comment !== "string") return;
  return {
    choice,
    comment,
    ...(typeof color === "string" && color && { color }),
    ...(typeof asset === "string" && asset && { asset }),
  };
}

export function useCardActions({
  id,
  surface,
  replyKind,
  canReply,
  libraryFolder,
  onReply,
  onCancel,
  onClose,
}: {
  id: string;
  surface?: Surface;
  replyKind: ReplyKind;
  canReply: boolean;
  libraryFolder?: string;
  onReply: (reply: InteractiveRequest) => Promise<void>;
  onCancel?: (request: CancelInteractiveRequest) => Promise<void>;
  onClose?: (messageId: string) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const focusStatus = useRef(false);

  useEffect(() => {
    if (!surface || !canReply) return;
    const subscription = surface.onAction.subscribe(async ({ name, context, userMessage }) => {
      const values = readValues(replyKind, context);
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
  }, [canReply, id, libraryFolder, onReply, replyKind, surface]);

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

  async function closeCard(unfold: () => void) {
    if (pending.current || !onClose) return;
    pending.current = true;
    focusStatus.current = true;
    setSending(true);
    setError("");
    try {
      await onClose(id);
    } catch (problem) {
      focusStatus.current = false;
      unfold();
      setError(problem instanceof Error ? problem.message : "Не удалось закрыть карточку.");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return { error, setError, sending, focusStatus, cancelDelivery, closeCard };
}
