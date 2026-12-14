import type { Name } from "./catalog";

type Value = string | boolean | number;
export type Changes = Record<string, Value>;
type Field = {
  key: string;
  label: string;
  initial: Value;
  options?: string[];
  limit?: number;
  path?: string;
};
const size = ["small", "medium", "large"];
const images: [string, string, string] = [
  "assets/poster.webp",
  "assets/editorial.webp",
  "assets/swiss.webp",
];
const appearance = (button: boolean): Field[] => [
  {
    key: "color",
    label: "Цвет",
    initial: button ? "accent" : "panel",
    options: ["panel", "raised", "accent"],
  },
  { key: "size", label: button ? "Размер" : "Ширина", initial: "medium", options: size },
  { key: "padding", label: "Отступы", initial: "medium", options: size },
  { key: "radius", label: "Скругление", initial: "medium", options: ["none", ...size] },
];
const labels: Partial<Record<Name, string>> = {
  RadioGroup: "Концепция",
  TextArea: "Пожелание",
  Button: "Отправить",
  IconButton: "Отправить голос",
  Switch: "Плавный ход",
  Slider: "Длительность движения",
  Select: "Направление",
  NumberField: "Длительность, с",
  ColorPicker: "Акцент",
  AssetPicker: "Изображение",
  BeforeAfter: "Сравнение титров",
  Video: "Черновой монтаж",
  Tabs: "Сцены",
  TextField: "Замечание к сцене",
  Progress: "Готовность чернового монтажа",
  Badge: "Демонстрационные тоны",
  Icon: "Материалы варианта",
  Checkbox: "Shorten the opening",
};
const title = (initial: string): Field => ({ key: "title", label: "Заголовок", initial });
const text = (initial: string): Field => ({ key: "text", label: "Текст", initial });
const final = { key: "final", label: "Завершить после ответа", initial: true };
const scene = {
  key: "sceneId",
  path: "sceneId",
  label: "Сцена",
  initial: "opening-a",
  options: ["opening-a", "opening-b"],
};
const duration = {
  key: "duration",
  path: "duration",
  label: "Длительность, с",
  initial: 0.6,
  limit: 2,
};
const extra: Partial<Record<Name, Field[]>> = {
  Card: appearance(false),
  Button: [...appearance(true), final],
  IconButton: [
    { key: "icon", label: "Иконка", initial: "send", options: ["send", "check", "arrow-right"] },
    ...appearance(true),
    final,
  ],
  Text: [
    text("Выберите оформление"),
    { key: "variant", label: "Стиль", initial: "heading", options: ["heading", "body"] },
  ],
  Markdown: [text("**Shorten** the opening.")],
  Alert: [text("Only approved edits will be sent.")],
  Accordion: [title("First suggestion")],
  Badge: [
    { key: "tone", label: "Тон", initial: "neutral", options: ["neutral", "success", "warning"] },
  ],
  Icon: [
    {
      key: "name",
      label: "Иконка",
      initial: "film",
      options: ["film", "message", "info", "check"],
    },
  ],
  Progress: [{ key: "value", label: "Готовность", initial: 67, limit: 100 }],
  HtmlPreview: [title("Атлас")],
  Audio: [title("Низкий тон")],
  Image: [
    { key: "alt", label: "Подпись", initial: "Афиша" },
    { key: "src", label: "Изображение", initial: images[0], options: images },
  ],
  BeforeAfter: [
    { key: "before", label: "До", initial: images[1], options: images },
    { key: "after", label: "После", initial: images[2], options: images },
  ],
  ScenePreview: [scene],
  Tabs: [scene],
  Slider: [duration],
  NumberField: [duration],
};
export function fields(name: Name): Field[] {
  const label = labels[name];
  return [
    ...(label ? [{ key: "label", label: "Подпись", initial: label }] : []),
    ...(extra[name] ?? []),
  ];
}

// Only edit literals in our own fixtures. Never parse or rewrite user-entered Express.
export function customize(source: string, name: Name, changes: Changes) {
  const start = source.indexOf(name + "(") + name.length + 1;
  const edits: { at: number; length: number; value: string }[] = [];
  for (const { key, path, initial } of fields(name)) {
    const value = changes[key];
    if (value === undefined) continue;
    const token = path ? "$/" + path + " = " : key + "=";
    const literal = token + JSON.stringify(initial);
    const at = source.indexOf(literal, path ? 0 : start);
    if (at >= 0) edits.push({ at, length: literal.length, value: token + JSON.stringify(value) });
    else edits.push({ at: start, length: 0, value: token + JSON.stringify(value) + ", " });
  }
  return edits
    .sort((a, b) => b.at - a.at)
    .reduce((s, e) => s.slice(0, e.at) + e.value + s.slice(e.at + e.length), source);
}
