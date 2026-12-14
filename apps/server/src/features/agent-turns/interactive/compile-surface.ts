import { A2uiGenerator, CatalogConfig, ExpressFormatFactory, SkillGenerator } from "@a2ui/agent";
import { MessageProcessor } from "@a2ui/web_core";
import { animationBindings, animationForm } from "@bestgen/interactive-chat/animation";
import { catalog, choicePath, commentPath, components } from "@bestgen/interactive-chat/catalog";
import { surfaceComponents, type InteractiveMessage } from "@bestgen/interactive-chat/message";
import { animationExample } from "./animation-example";

const format = new ExpressFormatFactory({
  version: "1.0",
  allowedMessages: ["createSurface", "updateComponents", "updateDataModel"],
});
const generator = new A2uiGenerator([new CatalogConfig(catalog)]);
const capabilities = { "1.0": { supportedCatalogIds: [catalog.id] } };

const example = `<a2ui>
surface("design_choice")
$/choice = ""
$/comment = ""
root = Card(child=Column(children=[
  Text(text="Выберите оформление", variant="heading"),
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"},
    {label: "Карта", value: "map"}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранной концепцией."))
]))
</a2ui>`;

let help: string | undefined;
export function interactiveHelp() {
  return (help ??= [
    "# bestgen-ui",
    "Покажи интерактивную карточку, когда ответ нужен для продолжения работы. Опубликуй одну новую карточку за ход и заверши ход. Запиши блок A2UI Express в файл рядом с publish.mjs и передай путь локальной команде. Сохрани ID поверхности уникальным в чате. Для выбора с комментарием используй ровно по одному RadioGroup, TextArea и Button. Начальные значения /choice и /comment оставь пустыми. Полное поручение userMessage будет показано автору. При ошибке исправь описание. Если опубликовать его не удаётся, предложи автору тот же выбор обычным текстом.",
    example,
    "Для настройки анимации укажи ID целевой сцены в Row.motionScene. Slider и NumberField задают длительность одного движения в секундах с одинаковыми границами и шагом. Используй направление из left, right, up, down, а для плавности Switch. Превью показывает движение на демонстрационном элементе. Выбери подходящие границы и начальные значения, обязательно передай все три поля через Event.",
    animationExample,
    new SkillGenerator(format.createFormat([catalog]))
      .generateSkill({ name: "bestgen-ui" })
      .toMarkdown(),
  ].join("\n\n"));
}

export function compileSurface(source: string): Pick<InteractiveMessage, "surfaceId" | "messages"> {
  const processor = generator.createProcessor(capabilities, format);
  const parts = processor.parseResponse(source, { state: processor.createState() });
  const messages = parts.flatMap((part) => (part.type === "a2ui" ? part.a2ui : []));
  const surfaces = messages.flatMap((message) =>
    "createSurface" in message ? [message.createSurface] : [],
  );
  const [created] = surfaces;
  if (surfaces.length !== 1 || !created)
    throw new Error("Опубликуй одну новую поверхность A2UI с корневым компонентом root.");
  const { surfaceId } = created;
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(surfaceId))
    throw new Error(
      "Используй простой уникальный идентификатор поверхности длиной до 80 символов.",
    );
  const renderer = new MessageProcessor([catalog]);
  try {
    renderer.processMessages(messages);
    const surface = renderer.getSurface(surfaceId);
    if (!surface) throw new Error("Не удалось создать поверхность A2UI.");
    const wire = messages as InteractiveMessage["messages"];
    const nodes = surfaceComponents(wire);
    if (nodes.length > 40 || new Set(nodes.map(({ id }) => id)).size !== nodes.length)
      throw new Error(
        "Карточка должна содержать до 40 компонентов с уникальными идентификаторами.",
      );
    const button = oneComponent(nodes, "Button", components.Button.schema);
    const initialData = surface.dataModel.get("/");
    const motion = animationForm(wire);
    if (motion) {
      animationBindings.parse(button.action.event.context);
      if (nodes.some(({ component }) => component === "RadioGroup" || component === "TextArea"))
        throw new Error("Убери отдельные поля выбора из карточки анимации.");
      motion.validate(initialData);
      return { surfaceId, messages: wire };
    }
    if (!("choice" in button.action.event.context) || nodes.some(({ component }) =>
      component === "Slider" || component === "NumberField" || component === "Select" || component === "Switch"))
      throw new Error("Для карточки анимации укажи целевую сцену в Row.motionScene.");
    const choice = oneComponent(nodes, "RadioGroup", components.RadioGroup.schema);
    oneComponent(nodes, "TextArea", components.TextArea.schema);
    if (new Set(choice.options.map(({ value }) => value)).size !== choice.options.length)
      throw new Error("Задай разные значения вариантов выбора.");
    if (
      Object.keys(initialData).some((key) => key !== "choice" && key !== "comment") ||
      surface.dataModel.get(choicePath) !== "" ||
      surface.dataModel.get(commentPath) !== ""
    )
      throw new Error("Инициализируй только /choice и /comment пустыми строками.");
    return { surfaceId, messages: wire };
  } finally {
    renderer.dispose();
  }
}

function oneComponent<S>(
  nodes: { component: string }[],
  name: string,
  schema: { parse(value: unknown): S },
): S {
  const matching = nodes.filter(({ component }) => component === name);
  if (matching.length !== 1) throw new Error(`Добавь ровно один компонент ${name}.`);
  const {
    component: _component,
    id: _id,
    ...props
  } = matching[0] as { component: string; id: string };
  return schema.parse(props);
}
