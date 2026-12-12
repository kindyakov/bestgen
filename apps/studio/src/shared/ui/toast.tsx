"use client";

import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/react/toast";
import { CircleAlert, Check, Info, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { isValidElement } from "react";

export { toast } from "@ui-sdk/react/toast";

const icons = {
  default: Info,
  info: Info,
  success: Check,
  error: CircleAlert,
  warning: TriangleAlert,
  loading: LoaderCircle,
};

export function ToastViewport() {
  return (
    <ToastRegion
      aria-label="Уведомления"
      side="bottom"
      align="end"
      className="pointer-events-none fixed end-4 bottom-4 z-[80] m-0 w-[min(24rem,calc(100vw-2rem))]"
    >
      {(item) => {
        const Icon = icons[item.type];
        const data = item.data as
          { icon?: unknown; content?: unknown; confirm?: string } | undefined;
        return (
          <Toast
            data-toast-id={item.id}
            data-agent-confirm={data?.confirm}
            className="pointer-events-auto block rounded-2xl border border-edge bg-panel p-4 text-ink shadow-[0_8px_32px_rgb(0_0_0/0.22)]"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`grid size-9 shrink-0 place-items-center rounded-xl ${item.type === "error" ? "bg-danger/10 text-danger" : "bg-focus/10 text-focus"}`}
              >
                {isValidElement(data?.icon) ? (
                  data.icon
                ) : (
                  <Icon
                    className={`size-5 ${item.type === "loading" ? "motion-safe:animate-spin" : ""}`}
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <ToastTitle className="text-[0.9375rem] leading-5 font-semibold tracking-tight wrap-anywhere" />
                {item.description != null && (
                  <ToastDescription className="mt-1 text-[0.8125rem] leading-5 wrap-anywhere text-subtle" />
                )}
              </div>
              <ToastClose
                aria-label={
                  typeof item.cancel?.label === "string" ? item.cancel.label : "Закрыть уведомление"
                }
                action={item.cancel?.onCancel}
                className="-mt-1.5 -mr-1.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <X aria-hidden="true" className="size-4" />
              </ToastClose>
            </div>
            {isValidElement(data?.content) && <div className="mt-3">{data.content}</div>}
            {item.action && (
              <ToastAction className="mt-3 ml-12 inline-flex min-h-9 max-w-[calc(100%-3rem)] cursor-pointer items-center justify-center gap-2 rounded-lg border border-solid border-focus bg-action px-3.5 text-sm font-semibold whitespace-normal text-on-action hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />
            )}
          </Toast>
        );
      }}
    </ToastRegion>
  );
}
