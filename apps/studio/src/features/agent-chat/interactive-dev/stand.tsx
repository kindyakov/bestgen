"use client";
import { readAnimationValues } from "@bestgen/interactive-chat/animation";
import { reviewValues } from "@bestgen/interactive-chat/review";
import type { InteractiveMessage, InteractiveRequest } from "@bestgen/interactive-chat/message";
import { readStoryboardValues } from "@bestgen/interactive-chat/storyboard";
import { useCallback, useEffect, useRef, useState } from "react";
import { Blocks, Layers, Sun, Moon, Maximize, Minimize, Monitor } from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import { CatalogNav } from "./catalog-nav";
import { ExpressEditor } from "./express-editor";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { StudioSelect } from "@/shared/ui/studio-select";
import { RangeControl } from "../interactive/surface/controls";
import { ActionButton } from "@/shared/ui/action-button";
import { InteractiveCard } from "../interactive/interactive-card";
import { entries, names, type Name } from "./catalog";
import { examples, resources, layouts, wrapLayout } from "./examples";
import { voiceDemoAnswer } from "./voice-example";
import { customize, type Changes } from "./properties";
import { preview } from "./preview";
import { Inspector } from "./inspector";
import css from "./stand.module.css";

export function InteractiveStand() {
  const [name, setName] = useState<Name>("Card");
  const [composition, setComposition] = useState(false);
  const [search, setSearch] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [width, setWidth] = useState(420);
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState("active");
  const [editor, setEditor] = useState(false);
  const [changes, setChanges] = useState<Changes>({});
  const [draft, setDraft] = useState<string>();
  const [custom, setCustom] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState<InteractiveMessage>();
  const [reply, setReply] = useState<InteractiveRequest>();
  const respond = useCallback(async (value: InteractiveRequest) => setReply(value), []);
  const [error, setError] = useState("");
  const expandButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const item = examples.find((e) => e.components.includes(name))!;
  const [, Icon, description] = entries[name];
  const layout = composition ? undefined : layouts[name];
  const source = composition ? item.source : customize(layout ?? item.source, name, changes);
  const expression = custom ?? source;
  const fragment = layout && !expression.trimStart().startsWith("<a2ui>");
  const compiled = fragment ? wrapLayout(name, expression) : expression;
  const isolated = composition || (custom !== undefined && !fragment) ? undefined : name;
  function reset() {
    setDraft(undefined);
    setCustom(undefined);
    setChanges({});
    setReply(undefined);
    setRevision((n) => n + 1);
  }
  function select(next: Name, full = false) {
    setName(next);
    setComposition(full);
    setState("active");
    reset();
  }
  useEffect(() => {
    const controller = new AbortController();
    setMessage(undefined);
    setReply(undefined);
    setError("");
    async function run() {
      try {
        const result = await fetch("/api/bestgen/dev/interactive/compile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: compiled }),
          signal: controller.signal,
        });
        const data = await result.json();
        if (!result.ok) throw new Error(data.message || "Ошибка проверки");
        if (!controller.signal.aborted) setMessage(preview(data, isolated));
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Ошибка проверки");
      }
    }
    const timer = setTimeout(run, 60);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [compiled, isolated, revision]);
  useEffect(() => {
    if (expanded) closeButton.current?.focus();
  }, [expanded]);
  function close() {
    setExpanded(false);
    requestAnimationFrame(() => expandButton.current?.focus());
  }
  const initial = message?.messages.find((m) => "updateDataModel" in m)?.updateDataModel.value;
  const storyboard = readStoryboardValues(initial);
  const answered =
    reply?.values ??
    (storyboard && { ...storyboard, comment: "Пример замечания" }) ??
    readAnimationValues(initial) ??
    reviewValues.safeParse(initial).data ??
    (message?.surfaceId === "demo_voices"
      ? voiceDemoAnswer
      : { choice: "atlas", comment: "Пример ответа" });
  const input = draft ?? source;
  return (
    <main
      className={css.stand}
      data-theme={theme}
      data-stand-theme={theme}
      data-expanded={expanded}
      onKeyDown={(e) => {
        if (expanded && e.key === "Escape" && !e.defaultPrevented) close();
      }}
    >
      <header className={css.header} inert={expanded}>
        <div className={css.brand}>
          <img src="/bestgen-wordmark.png" className="studio-wordmark" alt="Bestgen" />
          <strong>A2UI</strong>
        </div>
        <SegmentedControl
          aria-label="Раздел каталога"
          className={css.tabs}
          value={composition ? "compositions" : "components"}
          onValueChange={(v) => {
            if (v) {
              select(name, v === "compositions");
              setSearch("");
            }
          }}
        >
          <SegmentedControlItem value="components" data-mode="components">
            <Blocks size={16} />
            Компоненты
          </SegmentedControlItem>
          <SegmentedControlItem value="compositions" data-mode="compositions">
            <Layers size={16} />
            Композиции
          </SegmentedControlItem>
        </SegmentedControl>
        <div className={css.tools}>
          <SegmentedControl
            className={css.segment}
            aria-label="Тема"
            value={theme}
            onValueChange={(v) => {
              if (v) setTheme(v);
            }}
          >
            {(["light", "dark"] as const).map((t) => (
              <SegmentedControlItem
                key={t}
                value={t}
                aria-label={t === "light" ? "Светлая тема стенда" : "Тёмная тема стенда"}
                title={t === "light" ? "Светлая тема" : "Тёмная тема"}
              >
                {t === "light" ? <Sun size={16} /> : <Moon size={16} />}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <Button
            className={css.tool}
            ref={expandButton}
            aria-label="Большой диалог"
            title="На весь экран"
            onClick={() => setExpanded(true)}
          >
            <Maximize size={17} />
          </Button>
        </div>
      </header>
      <CatalogNav
        name={name}
        composition={composition}
        search={search}
        setSearch={setSearch}
        expanded={expanded}
        select={select}
      />
      <section className={css.workspace}>
        <div className={css.intro} inert={expanded}>
          <span>
            <Icon size={22} />
          </span>
          <div>
            <h1>{composition ? item.name : name}</h1>
            <p>
              {composition ? "Пример сообщения в чате. Ответ остаётся на стенде." : description}
            </p>
          </div>
        </div>
        <div className={css.bar} inert={expanded}>
          <div className={css.row}>
            <Monitor size={16} />
            <RangeControl
              label="Ширина предпросмотра"
              min={280}
              max={1200}
              step={10}
              value={width}
              onChange={setWidth}
            />
            <output>{width} px</output>
          </div>
          <StudioSelect
            label="Состояние"
            value={state}
            onChange={setState}
            options={[
              { value: "active", label: "Активное" },
              { value: "disabled", label: "Недоступное" },
              { value: "answered", label: "Ответ отправлен" },
            ]}
          />
        </div>
        <section
          className={css.canvas}
          role={expanded ? "dialog" : undefined}
          aria-modal={expanded || undefined}
          aria-label={expanded ? "Большой предпросмотр" : "Предпросмотр"}
        >
          {expanded && (
            <Button className={css.exit} ref={closeButton} onClick={close}>
              <Minimize size={16} />
              Свернуть
            </Button>
          )}
          <div
            key="preview"
            className={css.frame}
            style={{ width: expanded ? "100%" : width }}
            data-preview={isolated ?? "composition"}
          >
            {error ? (
              <p role="alert" className="text-danger wrap-anywhere">
                {error}
              </p>
            ) : message ? (
              <InteractiveCard
                id="demo"
                message={
                  state === "answered"
                    ? {
                        ...message,
                        response: answered,
                        responseAction: name === "ApplyStyle" ? "apply_style" : undefined,
                      }
                    : message
                }
                disabled={state === "disabled"}
                onReply={respond}
                resources={resources}
                variantName="Пример на стенде"
              />
            ) : (
              <span role="status">Загрузка…</span>
            )}
            {reply && (
              <pre role="status" className={css.result}>
                {JSON.stringify(reply, null, 2)}
              </pre>
            )}
          </div>
        </section>
        <ExpressEditor
          input={input}
          layout={!!layout}
          expanded={expanded}
          editor={editor}
          setEditor={setEditor}
          setDraft={setDraft}
          reset={reset}
          apply={() => {
            setCustom(input);
            setRevision((n) => n + 1);
          }}
        />
      </section>
      <div className={css.side} inert={expanded}>
        {composition ? (
          <>
            <div className={css.sectionTitle}>
              <Blocks size={16} />В карточке
            </div>
            <div className={css.list}>
              {names
                .filter(
                  (n) =>
                    message &&
                    message.messages.some(
                      (m) =>
                        "createSurface" in m &&
                        m.createSurface.components?.some((c) => c.component === n),
                    ),
                )
                .map((n) => {
                  const Glyph = entries[n][1];
                  return (
                    <Button
                      key={n}
                      onClick={() => {
                        select(n);
                        setSearch("");
                      }}
                    >
                      <Glyph size={16} />
                      {n}
                    </Button>
                  );
                })}
            </div>
          </>
        ) : custom !== undefined || draft !== undefined ? (
          <div className={css.fields}>
            <p>В редакторе свой код. Сбросьте его, чтобы вернуться к свойствам компонента.</p>
            <ActionButton onClick={reset}>Вернуться к {name}</ActionButton>
          </div>
        ) : (
          <Inspector
            name={name}
            changes={changes}
            change={setChanges}
            reset={reset}
            showExample={() => {
              select(name, true);
              setSearch("");
            }}
            openCode={() => setEditor(true)}
          />
        )}
      </div>
    </main>
  );
}
