import type { Name } from "./catalog";
import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { reviewExample } from "@bestgen/interactive-chat/examples/review";
import { styleExample, styleResources } from "./style-example";
import { storyboardDemoResources, storyboardStandExample } from "./storyboard-example";
import { voiceDemoMedia, voiceExample } from "./voice-example";

export const resources = {
  ...styleResources,
  media: { ...styleResources.media, ...voiceDemoMedia },
  storyboard: storyboardDemoResources,
};

const choiceFields = `  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"}, {label: "Карта", value: "map"}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранной концепцией."))`;

function demo(root: string) {
  return `<a2ui>
surface("demo")
$/choice = ""
$/comment = ""
root = ${root}
</a2ui>`;
}

const example = demo(`Card(child=Column(children=[
  Text(text="Выберите оформление", variant="heading"),
${choiceFields}
]))`);
// Add examples here as the catalog grows. Each example uses the same compiler
// and renderer as an agent message; one example can cover several components.
export const examples: { name: string; components: string[]; source: string }[] = [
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

// Layout samples use the same validated Express context as a card in chat.
export const layouts: Partial<Record<Name, string>> = {
  Card: `Card(child=Column(children=[
  Badge(label="Сцена 01", tone="success"),
  Text(text="Утро у моря", variant="heading"),
  Text(text="Камера медленно приближается к маяку. В кадре появляется название фильма.")
]))`,
  Column: `Column(children=[
  Card(child=Text(text="01   Подготовить сценарий")),
  Card(child=Text(text="02   Выбрать голос диктора")),
  Card(child=Text(text="03   Собрать видеоряд"))
])`,
  Row: `Row(children=[
  Card(child=Text(text="01   Сценарий")),
  Card(child=Text(text="02   Озвучка"))
])`,
  Grid: `Grid(children=[
  Image(src="assets/editorial.webp", alt="Редакционный"),
  Image(src="assets/poster.webp", alt="Афиша"),
  Image(src="assets/swiss.webp", alt="Сетка")
])`,
};
export function wrapLayout(name: Name, expression: string) {
  const container = name === "Column" ? "Grid" : "Column";
  return demo(`${container}(children=[
  ${expression},
${choiceFields}
])`);
}
