"use client";

import { copyText, Response } from "@workerdeck/ui";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";

type CopyState = "copied" | "failed" | undefined;
const codeCopyButton = '[data-streamdown="code-block-copy-button"]';

function useCopyFeedback() {
  const [state, setState] = useState<CopyState>();
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timeout.current), []);
  async function copy(value: string) {
    const copied = await copyText(value);
    setState(copied ? "copied" : "failed");
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setState(undefined), 2200);
  }
  return { copy, state };
}

function CopyFeedback({ state }: { state: CopyState }) {
  if (!state) return null;
  return state === "copied" ? (
    <span role="status" className="text-xs text-subtle">
      Скопировано
    </span>
  ) : (
    <span role="alert" className="text-xs text-danger">
      Не удалось скопировать. Проверьте доступ к буферу обмена.
    </span>
  );
}

export function CopyChatMessage({ text }: { text: string }) {
  const { copy, state } = useCopyFeedback();
  return (
    <div className="flex items-center gap-1">
      <ActionButton
        intent="quiet"
        aria-label="Копировать сообщение"
        title="Копировать сообщение"
        className="size-7 min-h-7 shrink-0 px-0 text-subtle"
        onClick={() => void copy(text)}
      >
        {state === "copied" ? (
          <Check aria-hidden className="size-3.5 text-success" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
      </ActionButton>
      <CopyFeedback state={state} />
    </div>
  );
}

export function ChatAgentResponse({ text, streaming }: { text: string; streaming?: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  const { copy, state } = useCopyFeedback();

  useEffect(() => {
    const root = body.current;
    if (!root) return;
    function labelButtons() {
      root?.querySelectorAll<HTMLButtonElement>(codeCopyButton).forEach((button) => {
        button.setAttribute("aria-label", "Копировать код");
        button.title = "Копировать код";
      });
    }
    labelButtons();
    const observer = new MutationObserver(labelButtons);
    observer.observe(root, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={body}
      onClickCapture={(event) => {
        const target = event.target instanceof Element && event.target.closest(codeCopyButton);
        if (!target) return;
        const block = target.closest('[data-streamdown="code-block"]');
        const code = block?.querySelector<HTMLElement>("pre code");
        if (code === undefined || code === null) return;
        event.preventDefault();
        event.stopPropagation();
        const lines = [...code.children];
        void copy(
          lines.length
            ? lines.map((line) => (line.textContent === "\n" ? "" : line.textContent)).join("\n")
            : code.textContent,
        );
      }}
    >
      <Response streaming={streaming}>{text}</Response>
      <CopyFeedback state={state} />
    </div>
  );
}
