"use client";

import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from "@ui-sdk/react/progress";
import {
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  CircleAlert,
  Download,
  RefreshCw,
  RotateCw,
  ShieldCheck,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { ActionTooltip } from "@/shared/ui/action-tooltip";
import { toast } from "@/shared/ui/toast";

type UpdateStatus =
  paths["/desktop/update"]["get"]["responses"][200]["content"]["application/json"];
type InstalledStatus = Exclude<UpdateStatus, { status: "disabled" }>;
type Phase = "idle" | "downloading" | "ready" | "restarting" | "failed" | "blocked";
type DownloadSize = [received: number, total: number];
const noticeId = "desktop-update";
const restartLabel = "Установить и перезапустить";
const restartConfirm = "Устанавливает обновление и закрывает Studio";
const messages = {
  ready: "Сохраните работу и дождитесь завершения экспорта.",
  restarting: "Перезапускаем Bestgen…",
  failed: "Не удалось подготовить обновление. Попробуйте ещё раз.",
};

declare global {
  interface Window {
    __BESTGEN_DESKTOP_VERSION__?: string;
    __TAURI_INTERNALS__: {
      invoke(command: "update_progress"): Promise<DownloadSize | null>;
      invoke(
        command: "prepare_update" | "install_update",
        args: { version: string },
      ): Promise<void>;
    };
  }
}

const UpdateContext = createContext<{
  installedVersion?: string;
  status?: InstalledStatus;
  checking: boolean;
  phase: Phase;
  blockedReason: string;
  size: DownloadSize | null;
  prepare: (version: string) => Promise<void>;
  install: (version: string) => Promise<void>;
  check: (startup: boolean) => Promise<void>;
} | null>(null);

const mib = new Intl.NumberFormat("ru", { maximumFractionDigits: 1 });
function transferTitle(size: DownloadSize | null) {
  if (!size) return "Готовим загрузку…";
  return size[0] === size[1] ? "Проверяем файлы…" : "Скачиваем обновление";
}

function DownloadTitle() {
  return transferTitle(useContext(UpdateContext)?.size ?? null);
}

function DownloadProgress() {
  const size = useContext(UpdateContext)?.size;
  const percent = size ? Math.floor((size[0] / size[1]) * 100) : null;
  return (
    <Progress value={percent} className="min-w-0 items-center gap-x-3 gap-y-2 tabular-nums">
      <ProgressTrack className="h-1.5 rounded-full bg-edge">
        <ProgressIndicator className="rounded-full bg-focus transition-[width] duration-300 ease-linear data-indeterminate:w-1/3 data-indeterminate:bg-none motion-safe:data-indeterminate:animate-[update-wait_1.4s_ease-in-out_infinite] motion-reduce:transition-none" />
      </ProgressTrack>
      <ProgressLabel className="text-xs text-subtle">
        {size
          ? `${mib.format(size[0] / 1048576)} из ${mib.format(size[1] / 1048576)} МиБ`
          : "Подключаемся к GitHub…"}
      </ProgressLabel>
      {percent !== null && <span className="text-xs font-semibold text-focus">{percent}%</span>}
    </Progress>
  );
}

export function DesktopUpdates({ children }: { children: ReactNode }) {
  const [installedVersion, setInstalledVersion] = useState<string>();
  const [status, setStatus] = useState<InstalledStatus>();
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [blockedReason, setBlockedReason] = useState("");
  const [size, setSize] = useState<DownloadSize | null>(null);
  useEffect(() => {
    if (phase !== "downloading") return;
    let active = true;
    let timer: number;
    const poll = async () => {
      const progress = await window.__TAURI_INTERNALS__.invoke("update_progress").catch(() => null);
      if (!active) return;
      if (progress && progress[1] > 0) setSize(progress);
      timer = window.setTimeout(poll, 400);
    };
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [phase]);
  const inFlight = useRef(false);
  const begin = useCallback((next: Phase) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    toast.dismiss(noticeId);
    setPhase(next);
    return true;
  }, []);
  const fail = useCallback((error: unknown) => {
    const blocked =
      typeof error === "string" && error.startsWith("user-data:")
        ? error.slice("user-data:".length)
        : "";
    inFlight.current = false;
    setBlockedReason(blocked);
    setPhase(blocked ? "blocked" : "failed");
    toast.error(blocked ? "Обновление приостановлено" : "Сбой обновления", {
      id: noticeId,
      description: blocked || messages.failed,
      duration: blocked ? Infinity : undefined,
    });
  }, []);
  const install = useCallback(
    async (version: string) => {
      if (!begin("restarting")) return;
      try {
        await window.__TAURI_INTERNALS__.invoke("install_update", { version });
      } catch (error) {
        fail(error);
      }
    },
    [begin, fail],
  );

  const prepare = useCallback(
    async (version: string) => {
      if (!begin("downloading")) return;
      setSize(null);
      const progress = toast.loading(<DownloadTitle />, {
        id: `${noticeId}-progress`,
        description: `Bestgen ${version}`,
        data: { content: <DownloadProgress /> },
      });
      try {
        await window.__TAURI_INTERNALS__.invoke("prepare_update", { version });
        inFlight.current = false;
        setPhase("ready");
        toast.success("Обновление готово", {
          id: noticeId,
          data: { icon: <ShieldCheck className="size-5" />, confirm: restartConfirm },
          description: (
            <>
              <span className="mb-1 block tabular-nums">Bestgen {version}</span>
              {messages.ready}
            </>
          ),
          action: { label: restartLabel, onAction: () => void install(version) },
          duration: Infinity,
        });
      } catch (error) {
        fail(error);
      } finally {
        toast.dismiss(progress);
      }
    },
    [begin, fail, install],
  );

  const check = useCallback(
    async (startup: boolean) => {
      const currentVersion = window.__BESTGEN_DESKTOP_VERSION__;
      if (!currentVersion || !begin("idle")) return;
      setChecking(true);
      const unavailable = { status: "unavailable", currentVersion } as const;
      try {
        const result = await apiRequest<UpdateStatus>("/desktop/update");
        setStatus(result.status === "disabled" ? unavailable : result);
        if (startup && result.status === "available") {
          toast.info("Доступно обновление Bestgen", {
            id: noticeId,
            data: { icon: <ArrowUpCircle className="size-5" /> },
            description: (
              <span className="flex flex-wrap items-center gap-x-2 tabular-nums">
                {currentVersion}
                <ArrowRight aria-label="до версии" className="size-3.5" />
                <span className="font-medium text-ink">{result.version}</span>
              </span>
            ),
            action: { label: "Обновить", onAction: () => void prepare(result.version) },
            duration: Infinity,
          });
        }
      } catch {
        setStatus(unavailable);
      } finally {
        inFlight.current = false;
        setChecking(false);
      }
    },
    [begin, prepare],
  );

  useEffect(() => {
    setInstalledVersion(window.__BESTGEN_DESKTOP_VERSION__);
    void check(true);
  }, [check]);

  return (
    <UpdateContext.Provider
      value={{
        installedVersion,
        status,
        checking,
        phase,
        blockedReason,
        size,
        check,
        prepare,
        install,
      }}
    >
      {children}
    </UpdateContext.Provider>
  );
}

export function DesktopUpdateSettings() {
  const updates = useContext(UpdateContext);
  if (!updates?.installedVersion) return null;
  const { installedVersion, status, checking, phase, size, check, prepare, install } = updates;
  const { blockedReason } = updates;
  const failed = phase === "failed" || phase === "blocked";
  const canCheck = phase === "idle" || failed;
  const version = status?.status === "available" ? status.version : undefined;
  const error = status?.status === "unavailable" || failed;
  const StatusIcon = error
    ? CircleAlert
    : phase === "ready"
      ? ShieldCheck
      : version
        ? ArrowUpCircle
        : CheckCircle2;
  function statusText() {
    if (checking) return "Проверяем обновления…";
    if (phase === "downloading") return transferTitle(size);
    if (phase === "ready") return `Версия ${version} готова к установке. ${messages.ready}`;
    if (phase === "blocked") return blockedReason;
    if (phase !== "idle") return messages[phase];
    if (version) return `Доступна версия ${version}.`;
    if (error) return "Не удалось проверить обновления. Попробуйте ещё раз.";
    return status && "У вас актуальная версия.";
  }
  return (
    <section
      aria-labelledby="desktop-update-title"
      className="space-y-4 rounded-xl border border-edge bg-canvas/40 p-4"
    >
      <div className="flex items-center gap-3">
        <img src="/icon.png" alt="" width={40} height={40} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <h3 id="desktop-update-title" className="text-base font-semibold">
            Обновления Bestgen
          </h3>
          <p className="text-[0.8125rem] wrap-anywhere text-subtle tabular-nums">
            Версия {installedVersion}
          </p>
        </div>
        {version && canCheck && (
          <ActionTooltip
            label="Проверить обновления"
            render={
              <ActionButton
                intent="quiet"
                className="size-9 shrink-0 px-0 text-subtle"
                aria-label="Проверить обновления"
                disabled={checking}
                onClick={() => void check(false)}
              />
            }
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${checking ? "motion-safe:animate-spin" : ""}`}
            />
          </ActionTooltip>
        )}
      </div>
      <p
        role="status"
        className={`flex items-start gap-2 text-sm leading-5 wrap-anywhere ${error && !checking ? "text-danger" : "text-ink"}`}
      >
        {checking || phase === "restarting" ? (
          <RefreshCw
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-focus motion-safe:animate-spin"
          />
        ) : (
          phase !== "downloading" &&
          status && (
            <StatusIcon
              aria-hidden="true"
              className={`mt-0.5 size-4 shrink-0 ${error ? "" : "text-focus"}`}
            />
          )
        )}
        {statusText()}
      </p>
      {phase === "downloading" && <DownloadProgress />}
      {!version && (
        <ActionButton
          className="w-full gap-2"
          aria-busy={checking}
          disabled={checking}
          onClick={() => void check(false)}
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          Проверить обновления
        </ActionButton>
      )}
      {!checking && version && canCheck && (
        <ActionButton
          className="w-full gap-2"
          onClick={() => void prepare(version)}
          intent="primary"
        >
          <Download aria-hidden="true" className="size-4" />
          {failed ? "Повторить загрузку" : "Обновить"}
        </ActionButton>
      )}
      {version && phase === "ready" && (
        <ActionButton
          data-agent-confirm={restartConfirm}
          className="w-full gap-2"
          onClick={() => void install(version)}
          intent="primary"
        >
          <RotateCw aria-hidden="true" className="size-4" />
          {restartLabel}
        </ActionButton>
      )}
    </section>
  );
}
