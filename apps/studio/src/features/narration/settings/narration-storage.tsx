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
      className="mt-4 grid gap-2 border-t border-edge pt-4 text-sm"
    >
      <h3 className="font-semibold">Хранилище озвучки</h3>
      {size && (
        <div className="tabular-nums">
          <p>Образцы голосов · {formatBytes(size.samplesBytes)}</p>
          <p>Промежуточные записи · {formatBytes(size.intermediateBytes)}</p>
        </div>
      )}
      <p className="text-xs text-subtle">
        Очистка сохранит используемые записи, дубли и незавершённые сборки. За повторный синтез
        образцов провайдер может списать средства.
      </p>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          data-agent-confirm="Удаляет временные файлы и образцы голосов"
          disabled={busy || !size}
          onClick={() => load(true)}
        >
          Очистить временные файлы
        </ActionButton>
        <ActionButton intent="quiet" disabled={busy} onClick={() => load()}>
          Обновить размеры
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
