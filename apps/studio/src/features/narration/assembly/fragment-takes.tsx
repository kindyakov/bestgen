import { ActionButton } from "@/shared/ui/action-button";
import type { paths } from "@/shared/api/schema.generated";

export type Fragments =
  paths["/projects/{id}/narration/fragments"]["get"]["responses"][200]["content"]["application/json"];

export function FragmentTakes({
  item,
  number,
  base,
  current,
  disabled,
  select,
  repeat,
}: {
  item: Fragments["fragments"][number];
  number: number;
  base: string;
  current: number;
  disabled: boolean;
  select: (id: string) => void;
  repeat: (id: string) => void;
}) {
  return (
    <details>
      <summary className="cursor-pointer py-1 font-semibold">Дубли ({item.takes.length})</summary>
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
            {take.dialogue ? (
              <>
                <p className="text-subtle">
                  Диалог · {take.provider} · {take.model}
                </p>
                {take.text !== take.dialogue.lines.map((line) => line.text).join("\n") && (
                  <p className="whitespace-pre-wrap">Текст диктора · {take.text}</p>
                )}
                <ol className="grid gap-2">
                  {take.dialogue.lines.map((line, position) => (
                    <li key={line.speaker + "-" + position}>
                      <p className="text-xs whitespace-pre-wrap text-subtle">
                        <strong>{line.speaker}</strong> ·{" "}
                        {take.dialogue?.speakers.find(({ id }) => id === line.speaker)?.voice} ·{" "}
                        {line.instructions || "Без инструкции"}
                      </p>
                      <p className="whitespace-pre-wrap">{line.text}</p>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <>
                <p>{take.text}</p>
                <p className="text-subtle">
                  {take.provider} · {take.model} · {take.voice} ·{" "}
                  {take.instructions || "Без инструкции"}
                </p>
              </>
            )}
            {!take.compatible && <p>Текст или произношение изменились.</p>}
            {!take.settingsMatch && <p>Настройки отличаются от текущих.</p>}
            <audio
              aria-label={"Дубль " + (i + 1) + " фрагмента " + number}
              className="w-full min-w-0"
              controls
              preload="none"
              src={"/api/bestgen" + base + "/takes/" + encodeURIComponent(take.id) + "/audio"}
            />
            <div className="flex flex-wrap gap-2">
              {current !== i && take.compatible && (
                <ActionButton
                  disabled={disabled}
                  aria-label={"Выбрать дубль " + (i + 1) + " фрагмента " + number}
                  onClick={() => select(take.id)}
                >
                  Выбрать
                </ActionButton>
              )}
              <ActionButton
                className="whitespace-normal"
                disabled={disabled || (!!take.dialogue && !take.compatible)}
                intent="quiet"
                aria-label={
                  "Повторить дубль " + (i + 1) + " фрагмента " + number + " с исходными настройками"
                }
                onClick={() => repeat(take.id)}
              >
                Повторить с исходными настройками
              </ActionButton>
            </div>
          </section>
        ))}
      </div>
    </details>
  );
}
