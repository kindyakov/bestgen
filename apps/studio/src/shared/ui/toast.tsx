"use client";

import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/react/toast";
import { X } from "lucide-react";

export { toast } from "@ui-sdk/react/toast";

export function ToastViewport() {
  return (
    <ToastRegion
      aria-label="Уведомления"
      side="bottom"
      align="end"
      className="pointer-events-none fixed end-4 bottom-4 z-[80] w-[min(22rem,calc(100vw-2rem))]"
    >
      {(item) => (
        <Toast className="pointer-events-auto rounded-xl border border-edge bg-panel p-4 text-ink shadow-xl">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <ToastTitle className="text-sm font-semibold" />
              {item.description != null && (
                <ToastDescription className="mt-1 text-sm break-words text-subtle" />
              )}
            </div>
            <ToastClose
              aria-label={
                typeof item.cancel?.label === "string" ? item.cancel.label : "Закрыть уведомление"
              }
              action={item.cancel?.onCancel}
              className="grid size-8 shrink-0 place-items-center rounded-md text-subtle hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <X aria-hidden="true" className="size-4" />
            </ToastClose>
          </div>
          {item.action && (
            <ToastAction className="mt-3 inline-flex min-h-9 items-center rounded-md bg-action px-3 text-sm font-semibold text-on-action hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />
          )}
        </Toast>
      )}
    </ToastRegion>
  );
}
