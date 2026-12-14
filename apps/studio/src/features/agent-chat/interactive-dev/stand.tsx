"use client";
import { components } from "@bestgen/interactive-chat/catalog";
import { readAnimationValues } from "@bestgen/interactive-chat/animation";
import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { reviewExample } from "@bestgen/interactive-chat/examples/review";
import { reviewValues } from "@bestgen/interactive-chat/review";
import {
  surfaceComponents,
  type InteractiveMessage,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { readStoryboardValues, storyboardForm } from "@bestgen/interactive-chat/storyboard";
import { useCallback, useEffect, useState } from "react";
import { InteractiveCard } from "../interactive/interactive-card";
import { styleExample, styleResources } from "./style-example";
import {
  storyboardDemoScenes,
  storyboardDemoResources,
  storyboardStandExample,
} from "./storyboard-example";
import { voiceDemoAnswer, voiceDemoMedia, voiceExample } from "./voice-example";

const resources = {
  ...styleResources,
  media: { ...styleResources.media, ...voiceDemoMedia },
  storyboard: storyboardDemoResources,
};

const example = `<a2ui>
surface("demo")
$/choice = ""
$/comment = ""
root = Card(child=Column(children=[
  Text(text="Выберите оформление", variant="heading"),
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"}, {label: "Карта", value: "map"}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранной концепцией."))
]))
</a2ui>`;

// Add examples here as the catalog grows. Each example uses the same compiler
// and renderer as an agent message; one example can cover several components.
const examples: { name: string; components: string[]; source: string }[] = [
  {
    name: "Выбор оформления",
    components: ["Column", "Card", "Text", "RadioGroup", "TextArea", "Button"],
    source: example,
  },
  {
    name: "Настройка анимации",
    components: ["Row", "Slider", "NumberField", "Select", "Switch"],
    source: animationExample,
  },
  {
    name: "Выбор замечаний",
    components: ["Accordion", "Checkbox", "Markdown", "Alert", "Divider"],
    source: reviewExample,
  },
  styleExample,
  voiceExample,
  storyboardStandExample,
];

export function InteractiveStand() {
  const [source, setSource] = useState(example);
  const [component, setComponent] = useState<keyof typeof components>("Card");
  const [message, setMessage] = useState<InteractiveMessage>();
  const [error, setError] = useState("");
  const [reply, setReply] = useState<InteractiveRequest>();
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [width, setWidth] = useState(400);
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<"active" | "disabled" | "answered">("active");
  const compile = useCallback(async (value: string) => {
    setError("");
    try {
      const result = await fetch("/api/bestgen/dev/interactive/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: value }),
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.message || "Ошибка проверки");
      setReply(undefined);
      const surface: Pick<InteractiveMessage, "surfaceId" | "messages"> = data;
      const scenes = storyboardForm(surfaceComponents(surface.messages))?.map((id, index) => ({
        id,
        position: index + 1,
        name: Object.hasOwn(storyboardDemoScenes, id) ? "Заставка" : id,
      }));
      setMessage({ ...surface, scenes, session: { sessionId: "demo", conversation: 0 } });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Ошибка проверки");
    }
  }, []);
  useEffect(() => {
    void compile(example);
  }, [compile]);
  const respond = useCallback(async (value: InteractiveRequest) => {
    setReply(value);
  }, []);
  const initialData = message?.messages.find((wire) => "updateDataModel" in wire)?.updateDataModel
    .value;
  const storyboard = readStoryboardValues(initialData);
  const answered =
    reply?.values ??
    (storyboard && { ...storyboard, comment: "Пример замечания" }) ??
    readAnimationValues(initialData) ??
    reviewValues.safeParse(initialData).data ??
    (message?.surfaceId === "demo_voices"
      ? voiceDemoAnswer
      : { choice: "atlas", comment: "Пример ответа" });
  return (
    <main data-theme={theme} data-stand-theme={theme} className="min-h-screen bg-base p-6 text-ink">
      <h1 className="text-xl font-semibold">Стенд A2UI</h1>
      <p>Демонстрационные данные не меняют проект и не требуют вызова модели.</p>
      <div className="my-4 flex flex-wrap gap-3">
        <button aria-label="Светлая тема стенда" onClick={() => setTheme("light")}>
          Светлая тема
        </button>
        <button onClick={() => setTheme("dark")}>Тёмная тема</button>
        <label>
          Ширина{" "}
          <input
            aria-label="Ширина предпросмотра"
            type="range"
            min="280"
            max="1200"
            value={width}
            onChange={(e) => setWidth(Number(e.target.value))}
          />{" "}
          {width}px
        </label>
        <button aria-label="Большой диалог" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Закрыть диалог" : "Большой диалог"}
        </button>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="grid content-start gap-3">
          <label>
            Компонент каталога{" "}
            <select
              value={component}
              onChange={(e) => setComponent(e.target.value as keyof typeof components)}
            >
              {Object.keys(components).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <p>Свойства: {Object.keys(components[component].schema.shape).join(", ")}</p>
          <div>
            Примеры:{" "}
            {examples
              .filter((item) => item.components.includes(component))
              .map((item) => (
                <button
                  key={item.name}
                  data-stand-example={item.name}
                  onClick={() => {
                    setSource(item.source);
                    void compile(item.source);
                  }}
                >
                  {item.name}
                </button>
              ))}
          </div>
          <label>
            Состояние{" "}
            <select value={state} onChange={(e) => setState(e.target.value as typeof state)}>
              <option value="active">Активное</option>
              <option value="disabled">Недоступное</option>
              <option value="answered">Ответ отправлен</option>
            </select>
          </label>
          <label htmlFor="source">Пример A2UI Express</label>
          <textarea
            id="source"
            aria-label="Описание A2UI"
            className="min-h-96 w-full rounded border p-3 font-mono text-sm"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <div className="flex gap-4">
            <button aria-label="Проверить описание" onClick={() => void compile(source)}>
              Проверить и показать
            </button>
            <button
              onClick={() => {
                setSource(example);
                void compile(example);
              }}
            >
              Сбросить пример
            </button>
          </div>
          {error && (
            <pre role="alert" className="whitespace-pre-wrap text-danger">
              {error}
            </pre>
          )}
          {reply && (
            <pre role="status" className="whitespace-pre-wrap">
              {JSON.stringify(reply, null, 2)}
            </pre>
          )}
        </section>
        <section
          role={expanded ? "dialog" : undefined}
          aria-modal={expanded || undefined}
          aria-label={expanded ? "Большой предпросмотр" : undefined}
          className={
            expanded
              ? "fixed inset-4 z-50 overflow-auto rounded-xl border bg-panel p-6 shadow-xl"
              : "min-w-0"
          }
        >
          {expanded && <button onClick={() => setExpanded(false)}>Закрыть диалог</button>}
          <div
            key="preview"
            style={{ maxWidth: expanded ? "100%" : width }}
            className="min-w-0 rounded-xl border bg-panel p-4"
          >
            {message && (
              <InteractiveCard
                id="demo"
                message={state === "answered" ? { ...message, response: answered } : message}
                disabled={state === "disabled"}
                onReply={respond}
                resources={resources}
                variantName="Пример на стенде"
              />
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
