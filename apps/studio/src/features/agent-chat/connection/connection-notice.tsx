import { RefreshCw, WifiOff } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";

export function ConnectionNotice({ retry, checking }: { retry: () => void; checking: boolean }) {
  return (
    <div className="chat-connection">
      <div className="flex items-center gap-2 rounded-xl border border-[var(--connection-accent)]/25 bg-[var(--connection-accent)]/[0.065] p-2 @[23rem]:gap-3 @[23rem]:px-3 @[23rem]:py-2.5">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--connection-accent)]/10 text-[var(--connection-accent)]"
        >
          <WifiOff className="size-4" />
        </span>
        <div role="status" className="min-w-0 flex-1">
          <p className="text-[13px] leading-5 font-semibold text-ink">Нет связи с сервером</p>
          <p className="text-xs leading-4 text-subtle">Пробуем снова…</p>
        </div>
        <ActionButton
          aria-label="Восстановить соединение"
          title="Восстановить соединение"
          onClick={retry}
          disabled={checking}
          aria-busy={checking}
          className="min-h-8! shrink-0 gap-1.5! rounded-lg! border-[var(--connection-accent)]/35! bg-panel! px-2! text-xs! enabled:hover:bg-control-hover! @[23rem]:px-2.5!"
        >
          <RefreshCw
            aria-hidden
            className={`size-3.5 ${checking ? "motion-safe:animate-spin" : ""}`}
          />
          <span>Повторить</span>
        </ActionButton>
      </div>
    </div>
  );
}
