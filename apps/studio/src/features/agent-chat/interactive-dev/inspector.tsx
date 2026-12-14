import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { StudioSelect } from "@/shared/ui/studio-select";
import { RangeControl, ToggleControl, ColorControl } from "../interactive/surface/controls";
import { components } from "@bestgen/interactive-chat/catalog";
import { ArrowUpRight, RotateCcw, SlidersHorizontal, Braces } from "lucide-react";
import { fields, type Changes } from "./properties";
import type { Name } from "./catalog";
import { examples } from "./examples";
import css from "./stand.module.css";

const propertyInfo: Record<string, string> = {
  child: "Вложенный компонент",
  children: "Список дочерних компонентов",
  value: "Значение или привязка к данным",
  action: "Событие и текст поручения",
  options: "Варианты выбора",
  styles: "Оформление для каждого варианта",
  scenes: "Идентификаторы сцен",
  src: "Путь к файлу в проекте",
  motionScene: "Сцена анимации",
  sample: "Запись голоса",
  provider: "Провайдер озвучки",
  model: "Модель озвучки",
  voice: "Идентификатор голоса",
  useSelectedAsset: "Показывать выбранный материал",
  min: "Минимум",
  max: "Максимум",
  step: "Шаг изменения",
};
export function Inspector({
  name,
  changes,
  change,
  reset,
  showExample,
  openCode,
}: {
  name: Name;
  changes: Changes;
  change: (next: Changes) => void;
  reset: () => void;
  showExample: () => void;
  openCode: () => void;
}) {
  const controls = fields(name);
  const other = Object.entries(components[name].schema.shape).filter(
    ([key]) => !controls.some((f) => f.key === key && !f.path),
  );
  return (
    <aside className={css.inspector}>
      <div className={css.sectionTitle}>
        <SlidersHorizontal size={16} />
        Свойства
        <Button
          className={css.tool}
          title="Сбросить свойства"
          aria-label="Сбросить свойства"
          onClick={reset}
        >
          <RotateCcw size={15} />
        </Button>
      </div>
      <div className={css.fields}>
        {controls.map(({ key, label, initial, options, limit }) => {
          const value = changes[key] ?? initial;
          const set = (v: string | boolean | number) => change({ ...changes, [key]: v });
          return (
            <div key={key}>
              <label htmlFor={"prop-" + key}>
                {label}
                <code>{key}</code>
              </label>
              {typeof value === "boolean" ? (
                <ToggleControl label={label} value={value} onChange={set} />
              ) : typeof value === "number" ? (
                <div className={css.row}>
                  <RangeControl
                    label={label}
                    min={limit === 2 ? 0.2 : 0}
                    max={limit ?? 100}
                    step={limit === 2 ? 0.1 : 1}
                    value={value}
                    onChange={set}
                  />
                  <output>{value}</output>
                </div>
              ) : (
                <div className="grid min-w-0 gap-3">
                  {options ? (
                    <StudioSelect
                      label={label}
                      className="w-full bg-canvas!"
                      value={value.startsWith("#") ? "hex" : value}
                      onChange={(v) => set(v === "hex" ? "#5949AD" : v)}
                      options={[
                        ...options.map((o) => ({ label: o, value: o })),
                        ...(key === "color" ? [{ label: "Свой цвет", value: "hex" }] : []),
                      ]}
                    />
                  ) : (
                    <Input id={"prop-" + key} type="text" value={value} onValueChange={set} />
                  )}
                  {key === "color" && value.startsWith("#") && (
                    <ColorControl label={label} value={value} onChange={set} />
                  )}
                </div>
              )}
            </div>
          );
        })}
        {!controls.length && !other.length && <p>У компонента нет параметров.</p>}
        {other.length > 0 && (
          <div>
            <Button className={css.link} onClick={openCode}>
              <Braces size={15} />В коде Express <ArrowUpRight size={14} />
            </Button>
            {other.map(([key, schema]) => (
              <div key={key} className={css.meta}>
                <code>{key}</code>
                <span>{propertyInfo[key] ?? schema.description ?? key}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={css.related}>
        <small>В составе карточки</small>
        <Button onClick={showExample} className={css.link}>
          {examples.find((e) => e.components.includes(name))?.name}
          <ArrowUpRight size={15} />
        </Button>
      </div>
    </aside>
  );
}
