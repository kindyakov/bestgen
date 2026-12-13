import { useRef, useState } from "react";
import { projectFileUrl } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { recognitionNotice } from "../recognition-notice";
import type { Recording, Transcript } from "./use-recording";

export function RecordingCheck({
  recording,
  previewUrl,
  transcript,
  disabled,
  check,
  rerecord,
}: {
  recording: Recording;
  previewUrl: string;
  transcript?: Transcript;
  disabled: boolean;
  check: (allowRecognition: boolean) => void;
  rerecord: (fragment?: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const hasMarks = recording.recognitionProviders?.length === 0;
  const cached = hasMarks || recording.hasTranscript || Boolean(transcript);
  const notice = recognitionNotice(recording.recognitionProviders);
  const player = useRef<HTMLAudioElement>(null);
  const [error, setError] = useState("");
  async function listen(start: number) {
    const el = player.current;
    if (!el) return;
    setError("");
    try {
      el.currentTime = start;
      await el.play();
    } catch {
      setError("Не удалось воспроизвести запись. Проверьте аудиофайл.");
    }
  }
  const issues = transcript?.discrepancies;
  return (
    <section
      className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm wrap-anywhere"
      aria-label="Проверка записи"
    >
      <strong>Проверка записи</strong>
      <p className="text-subtle">
        {hasMarks
          ? notice
          : cached
            ? "Используем готовое распознавание."
            : "Сравним запись с сохранённым текстом диктора."}{" "}
        {recording.source}
      </p>
      {confirm && !cached ? (
        <div className="grid gap-2 rounded-lg bg-raised p-3">
          <p>{notice}</p>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              disabled={disabled}
              data-agent-confirm={notice}
              onClick={() => {
                setConfirm(false);
                check(true);
              }}
            >
              Распознать и проверить
            </ActionButton>
            <ActionButton intent="quiet" onClick={() => setConfirm(false)}>
              Отмена
            </ActionButton>
          </div>
        </div>
      ) : (
        <ActionButton
          className="justify-self-start"
          disabled={disabled}
          onClick={() => (cached ? check(false) : setConfirm(true))}
        >
          Проверить текст
        </ActionButton>
      )}
      {transcript && (
        <>
          <p role="status">
            {issues?.length
              ? "Возможные расхождения · " + issues.length
              : issues
                ? "Расхождений не найдено."
                : "Текст распознан."}
          </p>
          {recording.source && (
            <audio
              ref={player}
              aria-label="Проверяемая запись"
              controls
              preload="none"
              className="w-full"
              src={projectFileUrl(previewUrl, recording.source)}
            />
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {!!issues?.length && (
            <ul className="max-h-64 overflow-auto divide-y divide-edge">
              {issues.map(({ kind, start, expected, actual, fragmentId }) => {
                const at = start.toFixed(2) + " с";
                const detail =
                  kind === "number"
                    ? "Число · " + expected + " → " + actual
                    : kind === "missing"
                      ? "Пропуск · " + expected
                      : "Повтор · " + actual;
                return (
                  <li
                    key={[kind, start, expected, actual, fragmentId].join(":")}
                    className="flex flex-wrap gap-2 items-center py-2"
                  >
                    <span className="mr-auto">{detail}</span>
                    <ActionButton
                      disabled={!recording.source}
                      className="tabular-nums"
                      onClick={() => listen(start)}
                    >
                      Слушать с {at}
                    </ActionButton>
                    <ActionButton
                      disabled={disabled}
                      aria-label={
                        (fragmentId ? "Переозвучить" : "Переозвучить весь текст") + " в " + at
                      }
                      onClick={() => {
                        player.current?.pause();
                        rerecord(fragmentId);
                      }}
                    >
                      {fragmentId ? "Переозвучить" : "Переозвучить весь текст"}
                    </ActionButton>
                  </li>
                );
              })}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer">Распознанный текст и границы слов</summary>
            <div className="max-h-60 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3">
              <p>{transcript.text}</p>
              <p className="mt-2 tabular-nums">
                {transcript.words
                  ?.map(
                    ({ start, end, word }) =>
                      start.toFixed(2) + " – " + end.toFixed(2) + " с  " + word,
                  )
                  .join("\n")}
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
