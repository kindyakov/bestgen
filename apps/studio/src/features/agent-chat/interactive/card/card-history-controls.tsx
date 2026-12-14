import { ChevronDown, ChevronUp, X } from "lucide-react";
import type { ReactNode } from "react";
import { ActionButton } from "@/shared/ui/action-button";

export function CardHistoryControls({
  folded,
  summary,
  contentId,
  status,
  onFold,
  onClose,
  closingDisabled,
}: {
  folded: boolean;
  summary: string;
  contentId: string;
  status: ReactNode;
  onFold: () => void;
  onClose?: () => void;
  closingDisabled: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      {folded && (
        <span className="min-w-0 truncate font-medium" title={summary}>
          {summary}
        </span>
      )}
      {status}
      <div className="ms-auto flex shrink-0 gap-1">
        <ActionButton
          intent="quiet"
          className="size-8 min-h-8 px-0"
          aria-label={folded ? "Развернуть карточку" : "Свернуть карточку"}
          aria-expanded={!folded}
          aria-controls={contentId}
          onClick={onFold}
        >
          {folded ? (
            <ChevronDown aria-hidden="true" size={16} />
          ) : (
            <ChevronUp aria-hidden="true" size={16} />
          )}
        </ActionButton>
        {onClose && (
          <ActionButton
            intent="quiet"
            className="size-8 min-h-8 px-0"
            aria-label="Закрыть карточку"
            title="Закрыть карточку"
            disabled={closingDisabled}
            onClick={onClose}
          >
            <X aria-hidden="true" size={16} />
          </ActionButton>
        )}
      </div>
    </div>
  );
}
