"use client";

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
import { toast } from "@/shared/ui/toast";

type UpdateStatus =
  paths["/desktop/update"]["get"]["responses"][200]["content"]["application/json"];
type InstalledStatus = Exclude<UpdateStatus, { status: "disabled" }>;

declare global {
  interface Window {
    __BESTGEN_DESKTOP_VERSION__?: string;
  }
}

const UpdateContext = createContext<{
  installedVersion?: string;
  status?: InstalledStatus;
  checking: boolean;
  check: (startup: boolean) => Promise<void>;
} | null>(null);

export function DesktopUpdates({ children }: { children: ReactNode }) {
  const [installedVersion, setInstalledVersion] = useState<string>();
  const [status, setStatus] = useState<InstalledStatus>();
  const [checking, setChecking] = useState(false);
  const inFlight = useRef(false);
  const check = useCallback(async (startup: boolean) => {
    const currentVersion = window.__BESTGEN_DESKTOP_VERSION__;
    if (!currentVersion || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    const unavailable = { status: "unavailable", currentVersion } as const;
    try {
      const result = await apiRequest<UpdateStatus>("/desktop/update");
      setStatus(result.status === "disabled" ? unavailable : result);
      if (startup && result.status === "available") {
        toast.info("Доступно обновление Bestgen", {
          description: `Версия ${result.version}`,
          action: { label: "Скачать установщик", href: result.downloadUrl },
          duration: Infinity,
        });
      }
    } catch {
      setStatus(unavailable);
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    setInstalledVersion(window.__BESTGEN_DESKTOP_VERSION__);
    void check(true);
  }, [check]);

  return (
    <UpdateContext.Provider value={{ installedVersion, status, checking, check }}>
      {children}
    </UpdateContext.Provider>
  );
}

export function DesktopUpdateSettings() {
  const updates = useContext(UpdateContext);
  if (!updates?.installedVersion) return null;
  const { installedVersion, status, checking, check } = updates;
  const message =
    status &&
    {
      current: "У вас актуальная версия.",
      unavailable: "Не удалось проверить обновления. Попробуйте ещё раз.",
      available: status.status === "available" ? `Доступна версия ${status.version}.` : "",
    }[status.status];
  return (
    <section aria-labelledby="desktop-update-title" className="space-y-3 border-b border-edge pb-5">
      <div>
        <h3 id="desktop-update-title" className="text-sm font-semibold">
          Обновления Bestgen
        </h3>
        <p className="mt-1 text-sm text-subtle">Установленная версия {installedVersion}</p>
      </div>
      <ActionButton aria-busy={checking} disabled={checking} onClick={() => void check(false)}>
        Проверить обновления
      </ActionButton>
      <p role="status" className="text-sm text-subtle">
        {checking ? "Проверяем обновления…" : message}
      </p>
      {!checking && status?.status === "available" && (
        <ActionButton render={<a href={status.downloadUrl} />} intent="primary">
          Скачать установщик
        </ActionButton>
      )}
    </section>
  );
}
