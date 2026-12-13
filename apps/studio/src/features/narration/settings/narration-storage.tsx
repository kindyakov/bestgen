import { HardDrive, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";

const storagePath = "/narration/settings/storage";
type StorageSize =
  paths[typeof storagePath]["get"]["responses"][200]["content"]["application/json"];

function formatBytes(size: number) {
  const step = size < 1024 ? 0 : Math.min(Math.floor(Math.log(size) / Math.log(1024)), 3);
  return (
    (size / 1024 ** step).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) +
    " " +
    ["Б", "КиБ", "МиБ", "ГиБ"][step]
  );
}
export function NarrationStorage() {
  const [size, setSize] = useState<StorageSize>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cleaned, setCleaned] = useState(false);
  async function load(clear = false) {
    setError("");
    setCleaned(false);
    setBusy(true);
    try {
      setSize(await apiRequest<StorageSize>(storagePath, clear ? "DELETE" : "GET"));
      setCleaned(clear);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Хранилище недоступно.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <section
      aria-label="Хранилище озвучки"
      className="grid min-w-0 gap-3 rounded-xl border border-edge bg-canvas/40 p-4 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <HardDrive aria-hidden="true" className="size-4 text-subtle" />
          Хранилище озвучки
        </h3>
        <ActionButton
          intent="quiet"
          aria-label="Обновить размеры"
          title="Обновить размеры"
          className="size-9 shrink-0 px-0!"
          disabled={busy}
          onClick={() => load()}
        >
          <RefreshCw aria-hidden="true" className="size-4" />
        </ActionButton>
      </div>
      {size && (
        <div className="grid gap-2 tabular-nums">
          <p className="flex justify-between gap-2">
            <span className="text-subtle">
              Образцы голосов<span className="sr-only"> · </span>
            </span>
            <span className="shrink-0">{formatBytes(size.samplesBytes)}</span>
          </p>
          <p className="flex justify-between gap-2">
            <span className="text-subtle">
              Промежуточные записи<span className="sr-only"> · </span>
            </span>
            <span className="shrink-0">{formatBytes(size.intermediateBytes)}</span>
          </p>
        </div>
      )}
      <p className="text-xs text-subtle">
        Очистка сохранит используемые записи, дубли и незавершённые сборки. За повторный синтез
        образцов провайдер может списать средства.
      </p>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          className="w-full whitespace-normal!"
          data-agent-confirm="Удаляет временные файлы и образцы голосов"
          disabled={busy || !size}
          onClick={() => load(true)}
        >
          Очистить временные файлы
        </ActionButton>
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {busy && <p role="status">Обновляем хранилище…</p>}
      {cleaned && (
        <p role="status" className="text-success">
          Временные файлы удалены.
        </p>
      )}
    </section>
  );
}
