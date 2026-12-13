import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { LoaderCircle, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";

const path = "/narration/settings/sample";
type Sample = paths[typeof path]["post"]["responses"][200]["content"]["application/json"];
type Parameters = paths[typeof path]["post"]["requestBody"]["content"]["application/json"];
type SavedSamples =
  paths["/narration/settings/samples"]["get"]["responses"][200]["content"]["application/json"];
const field = "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink";

export function VoiceSamples({
  params,
  voices,
  onChoose,
  children,
}: {
  params: Parameters;
  voices?: { id: string; label: string; description?: string }[];
  onChoose: (voice: string) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [text, setText] = useState(
    "Сегодня мы отправимся в путешествие и узнаем, как рождается звук.",
  );
  const [response, setResponse] = useState<{ identity: string; sample?: Sample; error?: string }>();
  const [loading, setLoading] = useState(false);
  const [loadingVoice, setLoadingVoice] = useState("");
  const [savedSamples, setSavedSamples] = useState<SavedSamples["samples"]>([]);
  const [savedOpen, setSavedOpen] = useState(false);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const query = search.trim().toLowerCase();
  const found = voices?.filter(({ id, label, description }) =>
    [id, label, description].some((part) => part?.toLowerCase().includes(query)),
  );
  const identity = JSON.stringify({ ...params, text });
  const { sample, error } = response?.identity === identity ? response : {};
  useEffect(() => {
    const player = audio.current;
    return () => player?.pause();
  }, [sample]);

  async function loadSaved() {
    setSavedError("");
    setSavedLoading(true);
    try {
      setSavedSamples((await apiRequest<SavedSamples>("/narration/settings/samples")).samples);
    } catch {
      setSavedError("Не удалось загрузить сохранённые образцы.");
    } finally {
      setSavedLoading(false);
    }
  }

  async function listen(voice: string, allowSynthesis?: boolean) {
    setLoading(true);
    setLoadingVoice(voice);
    setResponse(undefined);
    try {
      const result = await apiRequest<Sample>(path, "POST", {
        ...params,
        voice,
        text,
        allowSynthesis,
      });
      setResponse({
        identity,
        sample: result,
      });
      if (result.status === "ready" && savedOpen) void loadSaved();
    } catch (problem) {
      setResponse({
        identity,
        error: problem instanceof Error ? problem.message : "Не удалось получить образец.",
      });
    } finally {
      setLoading(false);
      setLoadingVoice("");
    }
  }
  return (
    <fieldset disabled={loading} className="grid min-w-0 gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        {children}
        <ActionButton
          aria-label="Послушать выбранный голос"
          disabled={!text.trim()}
          onClick={() => listen(params.voice)}
          className="gap-1.5 px-2.5 text-xs"
        >
          {loading ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Volume2 className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{loading ? "Готовим…" : "Послушать"}</span>
        </ActionButton>
      </div>
      {loading && (
        <p role="status" className="flex items-center gap-2 text-sm text-subtle">
          <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          Готовим образец голоса {loadingVoice}…
        </p>
      )}
      <ActionButton
        intent="quiet"
        className="justify-self-start text-xs"
        aria-expanded={savedOpen}
        onClick={() => {
          setSavedOpen(!savedOpen);
          if (!savedOpen) void loadSaved();
        }}
      >
        {savedOpen ? "Скрыть сохранённые образцы" : "Сохранённые образцы"}
      </ActionButton>
      {savedOpen && (
        <div className="grid gap-3 rounded-md border border-edge bg-panel p-3">
          {savedError && (
            <p role="alert" className="text-danger">
              {savedError}
            </p>
          )}
          {savedLoading && <p role="status">Загружаем образцы…</p>}
          {!savedLoading && !savedError && !savedSamples.length && (
            <p>Сохранённых образцов пока нет.</p>
          )}
          {savedSamples.map((item) => (
            <div
              key={item.id}
              className="grid gap-1 border-b border-edge pb-3 last:border-0 last:pb-0"
            >
              <p className="font-semibold">
                {item.voice} · {item.model}
              </p>
              <p className="text-xs text-subtle">
                {item.provider}
                {item.instructions && " · " + item.instructions}
              </p>
              <p className="text-xs wrap-anywhere">{item.text}</p>
              <audio
                controls
                className="w-full"
                aria-label={"Сохранённый образец " + item.voice}
                src={`data:${item.audioMime};base64,${item.audioBase64}`}
              />
            </div>
          ))}
        </div>
      )}
      <ActionButton
        intent="quiet"
        className="justify-self-start text-xs"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{open ? "Свернуть" : "Сравнить голоса"}</span>
        {!open && voices?.length ? " · " + voices.length : null}
      </ActionButton>
      {open && (
        <>
          <label className="grid gap-1">
            Текст образца
            <Textarea
              className={field + " py-2"}
              rows={2}
              maxLength={1000}
              value={text}
              onValueChange={setText}
            />
          </label>
          {voices?.length ? (
            <>
              <label className="grid gap-1">
                Поиск голоса
                <Input
                  className={field}
                  placeholder="Имя или характеристика"
                  value={search}
                  onValueChange={setSearch}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                />
              </label>
              <ul className="max-h-48 divide-y divide-edge overflow-y-auto overscroll-contain rounded-md border border-edge bg-panel">
                {found?.map(({ id, label, description }) => (
                  <li key={id} className="flex items-center gap-1 p-1">
                    <ActionButton
                      intent="quiet"
                      className="min-w-0 flex-1 justify-start! whitespace-normal! text-left"
                      aria-label={"Выбрать голос " + id}
                      onClick={() => onChoose(id)}
                    >
                      <span className="wrap-anywhere">
                        {label}
                        {label !== id && " · " + id}
                        {description && (
                          <span className="block text-xs font-normal text-subtle">
                            {description}
                          </span>
                        )}
                      </span>
                      {params.voice === id && (
                        <span className="ml-auto text-xs text-success">Выбран</span>
                      )}
                    </ActionButton>
                    <ActionButton
                      aria-label={"Послушать " + id}
                      disabled={!text.trim()}
                      onClick={() => listen(id)}
                    >
                      <Volume2 aria-hidden="true" className="size-4" />
                    </ActionButton>
                  </li>
                ))}
                {!found?.length && <li className="p-3">Голоса не найдены</li>}
              </ul>
            </>
          ) : null}
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {sample?.status === "confirmation-required" && (
        <div className="grid gap-2 rounded-md border border-edge bg-panel p-3 wrap-anywhere">
          <p>
            Новый образец {sample.voice} на модели {sample.model} расходует квоту провайдера. Повтор
            доступен локально.
          </p>
          <p>{text}</p>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              data-agent-confirm="Синтез расходует квоту провайдера"
              onClick={() => listen(sample.voice, true)}
            >
              Создать образец
            </ActionButton>
            <ActionButton onClick={() => setResponse(undefined)}>Отмена</ActionButton>
          </div>
        </div>
      )}
      {sample?.status === "ready" && (
        <>
          <p role="status" className="wrap-anywhere">
            Образец {sample.voice}
            {sample.cached && " · Из кеша"}
          </p>
          <audio
            ref={audio}
            aria-label={
              sample.voice === params.voice
                ? "Пример выбранного голоса"
                : "Пример голоса " + sample.voice
            }
            className="w-full"
            src={`data:${sample.audioMime};base64,${sample.audioBase64}`}
            controls
            autoPlay
          />
        </>
      )}
    </fieldset>
  );
}
