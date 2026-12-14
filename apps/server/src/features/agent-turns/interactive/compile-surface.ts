import { A2uiGenerator, CatalogConfig, ExpressFormatFactory, SkillGenerator } from "@a2ui/agent";
import { MessageProcessor } from "@a2ui/web_core";
import {
  assetPath,
  catalog,
  choicePath,
  colorPath,
  commentPath,
  components,
  hexColor,
} from "@bestgen/interactive-chat/catalog";
import { surfaceComponents, type InteractiveMessage } from "@bestgen/interactive-chat/message";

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
    "Покажи выбор с комментарием, когда ответ нужен для продолжения работы. Опубликуй одну новую карточку за ход и заверши ход. Запиши блок A2UI Express в файл рядом с publish.mjs и передай путь локальной команде. Сохрани ID поверхности уникальным в чате. Используй ровно по одному RadioGroup, TextArea и Button. Начальные значения /choice и /comment оставь пустыми. Полное поручение userMessage будет показано автору. При ошибке исправь описание. Если опубликовать его не удаётся, предложи автору тот же выбор обычным текстом.",
    example,
    [
      "## Сравнение оформления",
      "Размести по одному Image или HtmlPreview на концепцию внутри Grid и используй те же названия в RadioGroup. Для HtmlPreview подготовь статичный HTML со встроенными стилями. Image и BeforeAfter принимают PNG, JPEG, WebP или AVIF. Пути относительные к варианту. Bestgen сохраняет снимки файлов при публикации.",
      'AssetPicker(label="Изображение", value=$/asset) показывает разрешённые изображения варианта и выбранной автором библиотеки. Инициализируй $/asset пустой строкой и добавь asset: $/asset в контекст Button. Если Image должен показывать выбранный материал, добавь useSelectedAsset=true.',
      'ColorPicker(label="Акцент", value=$/color) требует начального шестизначного HEX-цвета и color: $/color в контексте Button.',
      'ApplyStyle(styles={atlas: "Фактура бумаги, крупные заголовки.", map: "Контрастные подписи и тёмный фон."}) даёт автору возможность заменить документ «Стиль ролика». Ключи должны совпадать со значениями RadioGroup. Studio сама показывает название операции, целевой вариант и кнопку согласия.',
    ].join("\n\n"),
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
    const choice = oneComponent(nodes, "RadioGroup", components.RadioGroup.schema);
    oneComponent(nodes, "TextArea", components.TextArea.schema);
    const button = oneComponent(nodes, "Button", components.Button.schema);
    const style = nodes.filter(({ component }) => component === "ApplyStyle");
    const assetPicker = nodes.filter(({ component }) => component === "AssetPicker");
    const colorPicker = nodes.filter(({ component }) => component === "ColorPicker");
    if ([style, assetPicker, colorPicker].some((entries) => entries.length > 1))
      throw new Error("Добавь не более одного ApplyStyle, AssetPicker и ColorPicker.");
    if (style.length) {
      const { styles } = oneComponent(nodes, "ApplyStyle", components.ApplyStyle.schema);
      if (
        Object.keys(styles).length !== choice.options.length ||
        choice.options.some(({ value }) => !Object.hasOwn(styles, value))
      )
        throw new Error("Для ApplyStyle укажи стиль для каждого варианта выбора.");
    }
    if (
      Boolean(button.action.event.context.color) !== Boolean(colorPicker.length) ||
      Boolean(button.action.event.context.asset) !== Boolean(assetPicker.length)
    )
      throw new Error("Добавь в контекст Button привязки для каждого ColorPicker и AssetPicker.");
    if (new Set(choice.options.map(({ value }) => value)).size !== choice.options.length)
      throw new Error("Задай разные значения вариантов выбора.");
    const initialData = surface.dataModel.get("/");
    const fields = [
      "choice",
      "comment",
      ...(assetPicker.length ? ["asset"] : []),
      ...(colorPicker.length ? ["color"] : []),
    ];
    if (
      Object.keys(initialData).some((key) => !fields.includes(key)) ||
      surface.dataModel.get(choicePath) !== "" ||
      surface.dataModel.get(commentPath) !== "" ||
      (assetPicker.length && surface.dataModel.get(assetPath) !== "") ||
      (colorPicker.length && !hexColor.safeParse(surface.dataModel.get(colorPath)).success)
    )
      throw new Error(
        "Инициализируй /choice, /comment и /asset пустыми строками, а /color — HEX-цветом.",
      );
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
