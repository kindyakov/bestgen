import { useEffect, useState, useRef } from "react";
import { Layers, Mic, Plus } from "lucide-react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import type { useNarrationJobs } from "./narration-jobs";

type Fragments =
  paths["/projects/{id}/narration/fragments"]["get"]["responses"][200]["content"]["application/json"];
type TakeRequest =
  paths["/projects/{id}/narration/fragments/{fragment}/takes"]["post"]["requestBody"]["content"]["application/json"];
const states = { ready: "Готов", changed: "Изменён", missing: "Без записи" };

export function FragmentList({
  path,
  revision,
  dirty,
  settingsDirty,
  disabled,
  jobs,
  onPending,
  assembly,
  prepare,
  target,
  onTargetShown,
  onChange,
}: {
  path: string;
  revision: string;
  dirty: boolean;
  settingsDirty: boolean;
  disabled: boolean;
  jobs: ReturnType<typeof useNarrationJobs>;
  onPending: (message: string) => void;
  assembly: { speed: number; duration?: number };
  prepare: () => void;
  target?: string;
  onTargetShown: () => void;
  onChange: () => void;
}) {
  const [data, setData] = useState<Fragments>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [retry, setRetry] = useState(0);
  const [confirm, setConfirm] = useState<{ fragment: string; request: TakeRequest }>();
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirm) confirmation.current?.querySelector("button")?.focus({ preventScroll: true });
    if (confirm) confirmation.current?.scrollIntoView({ block: "center" });
  }, [confirm]);
  useEffect(() => {
    if (dirty || settingsDirty || jobs.active) return;
    let active = true;
    setError("");
    setConfirm(undefined);
    apiRequest<Fragments>(path).then(
      (value) => {
        if (active) setData(value);
      },
      (problem: Error) => {
        if (active) {
          setData(undefined);
          setError(problem.message);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [path, revision, dirty, settingsDirty, jobs.active, jobs.jobs, retry]);

  useEffect(() => {
    if (!target || !data || dirty || settingsDirty) return;
    if (data.fragments.some((item) => item.id === target)) {
      setConfirm({ fragment: target, request: { mode: "new" } });
    } else setError("Текст изменился. Проверьте запись ещё раз и выберите фрагмент.");
    onTargetShown();
  }, [target, data, dirty, settingsDirty, onTargetShown]);

  async function run(label: string, operation: () => Promise<void>) {
    if (disabled) return;
    setBusy(label);
    onPending(label);
    setError("");
    setConfirm(undefined);
    onChange();
    try {
      await operation();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой озвучки.");
    } finally {
      onPending("");
      setBusy("");
    }
  }

  if (dirty || settingsDirty)
    return (
      <p className="p-4">
        {dirty ? "Сохраните текст" : "Сохраните настройки озвучки"}, чтобы обновить фрагменты.
      </p>
    );
  return (
    <div className="text-sm">
      <div className="sticky top-0 z-10 grid gap-2 border-b border-edge bg-panel px-5 py-3 sm:px-8">
        <div className="flex flex-wrap gap-2">
          <ActionButton
            intent="primary"
            disabled={disabled || !data?.fragments.length}
            onClick={prepare}
          >
            <Mic aria-hidden="true" className="size-4" />
            Озвучить изменения
          </ActionButton>
          <ActionButton
            disabled={
              disabled ||
              !data?.fragments.length ||
              data.fragments.some(
                (item) => !item.takes.some((t) => t.id === item.activeTake && t.compatible),
              )
            }
            onClick={() =>
              run("Собираем дорожку…", () => jobs.submit(path + "/assemble", assembly))
            }
          >
            <Layers aria-hidden="true" className="size-4" />
            Собрать дорожку
          </ActionButton>
        </div>
        <p className="text-xs text-subtle">
          Соберём выбранные дубли без нового синтеза. События с привязкой к фразе сдвинутся вместе с
          речью. Установленные вручную позиции сохранятся. Если понадобятся метки слов, отдельно
          запросим согласие на распознавание.
        </p>
        {busy && <p role="status">{busy}</p>}
        {error && (
          <div role="alert" className="text-danger">
            {error} <ActionButton onClick={() => setRetry(retry + 1)}>Обновить</ActionButton>
          </div>
        )}
      </div>
      {!data && !error && (
        <p className="p-4" role="status">
          Загружаем фрагменты…
        </p>
      )}
      {data && !data.fragments.length && <p className="p-4">Введите и сохраните текст диктора.</p>}
      <div className="divide-y divide-edge">
        {data?.fragments.map((item, index) => {
          const number = index + 1;
          const current = item.takes.findIndex((t) => t.id === item.activeTake);
          const base = path + "/" + encodeURIComponent(item.id);
          const request = confirm?.fragment === item.id ? confirm.request : undefined;
          const ask = (request: TakeRequest) => setConfirm({ fragment: item.id, request });
          return (
            <article
              key={item.id}
              aria-label={"Фрагмент " + number}
              className="grid gap-2 px-5 py-4 sm:px-8"
            >
              <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                <strong className="text-sm text-ink">Фрагмент {number}</strong>
                <span
                  className={item.status === "ready" ? "text-success" : "font-semibold text-ink"}
                >
                  {states[item.status]}
                </span>
                {item.start != null && item.end != null && (
                  <span className="tabular-nums">
                    {item.start.toFixed(2)} – {item.end.toFixed(2)} с
                  </span>
                )}
                {item.duration != null && <span>{item.duration.toFixed(2)} с</span>}
                {current >= 0 && <span className="ml-auto">Дубль {current + 1}</span>}
              </header>
              <p className="wrap-anywhere whitespace-pre-wrap">{item.text}</p>
              {item.text !== item.synthesisText && (
                <p className="wrap-anywhere text-subtle">Произношение · {item.synthesisText}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  disabled={disabled}
                  onClick={() => ask({ mode: "reuse" })}
                  aria-label={"Переозвучить фрагмент " + number}
                >
                  Переозвучить
                </ActionButton>
                <ActionButton
                  className="w-auto"
                  disabled={disabled}
                  onClick={() => ask({ mode: "new" })}
                  aria-label={"Новый дубль фрагмента " + number}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Новый дубль
                </ActionButton>
              </div>
              {request && (
                <div ref={confirmation} className="grid gap-2 rounded-lg bg-raised p-3">
                  <p>
                    {request.originalTake
                      ? "Повторим с исходными настройками дубля " +
                        (item.takes.findIndex((t) => t.id === request.originalTake) + 1) +
                        ". "
                      : request.mode === "new"
                        ? "Запишем ещё один дубль. "
                        : "При совпадении используем готовый дубль. "}
                    Синтез может быть платным.
                  </p>
                  <div className="flex gap-2">
                    <ActionButton
                      disabled={disabled}
                      data-agent-confirm="Возможна оплата синтеза"
                      onClick={() =>
                        run("Запускаем запись…", () => jobs.submit(base + "/takes", request))
                      }
                    >
                      Записать дубль
                    </ActionButton>
                    <ActionButton intent="quiet" onClick={() => setConfirm(undefined)}>
                      Отмена
                    </ActionButton>
                  </div>
                </div>
              )}
              {!!item.takes.length && (
                <details>
                  <summary className="cursor-pointer py-1 font-semibold">
                    Дубли ({item.takes.length})
                  </summary>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {item.takes.map((take, i) => (
                      <section
                        key={take.id}
                        className={
                          "grid min-w-0 content-start gap-2 rounded-lg border bg-canvas p-3 wrap-anywhere " +
                          (current === i ? "border-focus" : "border-edge")
                        }
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <strong>
                            {current === i ? "Выбран дубль " : "Дубль "}
                            {i + 1}
                          </strong>
                          <span>{take.duration.toFixed(2)} с</span>
                          <time className="text-xs text-subtle" dateTime={take.createdAt}>
                            {new Date(take.createdAt).toLocaleString("ru-RU")}
                          </time>
                        </div>
                        <p>{take.text}</p>
                        <p className="text-subtle">
                          {take.provider} · {take.model} · {take.voice} ·{" "}
                          {take.instructions || "Без инструкции"}
                        </p>
                        {!take.compatible && <p>Текст или произношение изменились.</p>}
                        {!take.settingsMatch && <p>Настройки отличаются от текущих.</p>}
                        <audio
                          aria-label={"Дубль " + (i + 1) + " фрагмента " + number}
                          className="w-full min-w-0"
                          controls
                          preload="none"
                          src={
                            "/api/bestgen" +
                            base +
                            "/takes/" +
                            encodeURIComponent(take.id) +
                            "/audio"
                          }
                        />
                        <div className="flex flex-wrap gap-2">
                          {current !== i && take.compatible && (
                            <ActionButton
                              disabled={disabled}
                              aria-label={"Выбрать дубль " + (i + 1) + " фрагмента " + number}
                              onClick={() =>
                                run("Выбираем дубль…", async () =>
                                  setData(
                                    await apiRequest<Fragments>(base + "/selection", "PUT", {
                                      take: take.id,
                                    }),
                                  ),
                                )
                              }
                            >
                              Выбрать
                            </ActionButton>
                          )}
                          <ActionButton
                            className="whitespace-normal"
                            disabled={disabled}
                            intent="quiet"
                            aria-label={
                              "Повторить дубль " +
                              (i + 1) +
                              " фрагмента " +
                              number +
                              " с исходными настройками"
                            }
                            onClick={() => ask({ mode: "new", originalTake: take.id })}
                          >
                            Повторить с исходными настройками
                          </ActionButton>
                        </div>
                      </section>
                    ))}
                  </div>
                </details>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
