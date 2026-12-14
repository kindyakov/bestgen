import { A2uiGenerator, CatalogConfig, ExpressFormatFactory, SkillGenerator } from "@a2ui/agent";
import { MessageProcessor } from "@a2ui/web_core";
import {
  assetPath,
  applyStyleAction,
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
    "Покажи выбор с комментарием, когда ответ нужен для продолжения работы. Запиши один блок A2UI Express на карточку в файл рядом с publish.mjs и передай путь локальной команде. Сохрани ID поверхности уникальным в чате. Если решение должен принять автор, заверши ход. Используй по одному RadioGroup и TextArea и хотя бы одну кнопку с уникальным именем события. Начальные значения /choice и /comment оставь пустыми. Полное поручение userMessage будет показано автору. Button с final=false отправит уточнение и оставит карточку активной. При ошибке исправь описание или предложи выбор текстом.",
    example,
    [
      "## Сравнение оформления",
      "Размести по одному Image или HtmlPreview на концепцию внутри Grid и используй те же названия в RadioGroup. Для HtmlPreview подготовь статичный HTML со встроенными стилями. Image и BeforeAfter принимают PNG, JPEG, WebP или AVIF. Пути относительные к варианту. Bestgen сохраняет снимки файлов при публикации.",
      'AssetPicker(label="Изображение", value=$/asset) показывает разрешённые изображения варианта и выбранной автором библиотеки. Инициализируй $/asset пустой строкой и добавь asset: $/asset в контекст Button. Если Image должен показывать выбранный материал, добавь useSelectedAsset=true.',
      'ColorPicker(label="Акцент", value=$/color) требует начального шестизначного HEX-цвета и color: $/color в контексте Button.',
      'ApplyStyle(styles={atlas: "Фактура бумаги, крупные заголовки.", map: "Контрастные подписи и тёмный фон."}) даёт автору возможность заменить документ «Стиль ролика». Ключи должны совпадать со значениями RadioGroup. Studio сама показывает название операции, целевой вариант и кнопку согласия.',
    ].join("\n\n"),
    'Для обновления активной карточки используй surface("design_choice", update=true) и опиши только изменившиеся компоненты с прежними ID. Для адресуемых компонентов укажи id при первой публикации. В обновлениях полей ввода сохраняй привязки $/choice и $/comment.',
    new SkillGenerator(format.createFormat([catalog]))
      .generateSkill({ name: "bestgen-ui" })
      .toMarkdown(),
  ].join("\n\n"));
}

type SurfaceContent = Pick<InteractiveMessage, "surfaceId" | "messages">;

export function compileSurface(source: string, existing: SurfaceContent[] = []): SurfaceContent {
  const processor = generator.createProcessor(capabilities, format);
  const state = processor.createState();
  for (const surface of existing) state.apply(surface.messages);
  const parts = processor.parseResponse(source, { state });
  const messages = parts.flatMap((part) => (part.type === "a2ui" ? part.a2ui : []));
  const targets = new Set(
    messages.map((message) => {
      if ("createSurface" in message) return message.createSurface.surfaceId;
      if ("updateComponents" in message) return message.updateComponents.surfaceId;
      if ("updateDataModel" in message) return message.updateDataModel.surfaceId;
      throw new Error("Команда принимает только создание и обновление карточки.");
    }),
  );
  const [surfaceId] = targets;
  if (!surfaceId || targets.size !== 1)
    throw new Error("Опубликуй или обнови ровно одну поверхность A2UI.");
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(surfaceId))
    throw new Error(
      "Используй простой уникальный идентификатор поверхности длиной до 80 символов.",
    );
  const previous = existing.find((surface) => surface.surfaceId === surfaceId);
  const wire = [...(previous?.messages ?? []), ...messages] as InteractiveMessage["messages"];
  const renderer = new MessageProcessor([catalog]);
  try {
    renderer.processMessages(wire);
    const surface = renderer.getSurface(surfaceId);
    if (!surface) throw new Error("Не удалось создать поверхность A2UI.");
    const nodes = surfaceComponents(wire);
    if (nodes.length > 40) throw new Error("Карточка должна содержать до 40 компонентов.");
    const choice = oneComponent(nodes, "RadioGroup", components.RadioGroup.schema);
    oneComponent(nodes, "TextArea", components.TextArea.schema);
    const buttons = nodes
      .filter(({ component }) => component === "Button")
      .map((node) => components.Button.schema.parse(propsOf(node)));
    const events = buttons.map(({ action }) => action.event.name);
    if (
      !events.length ||
      events.includes(applyStyleAction) ||
      new Set(events).size !== events.length
    )
      throw new Error(
        "Добавь кнопки с уникальными именами событий. Для применения стиля используй ApplyStyle.",
      );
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
      buttons.some(
        ({ action }) =>
          Boolean(action.event.context.color) !== Boolean(colorPicker.length) ||
          Boolean(action.event.context.asset) !== Boolean(assetPicker.length),
      )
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
    const created = wire.find((message) => "createSurface" in message);
    if (!created) throw new Error("Не удалось создать поверхность A2UI.");
    return {
      surfaceId,
      messages: [
        { ...created, createSurface: { ...created.createSurface, components: nodes } },
        { version: "1.0", updateDataModel: { surfaceId, path: "/", value: initialData } },
      ],
    };
  } finally {
    renderer.dispose();
  }
}

function propsOf({ component: _component, id: _id, ...props }: { component: string; id: string }) {
  return props;
}

function oneComponent<S>(
  nodes: { component: string; id: string }[],
  name: string,
  schema: { parse(value: unknown): S },
): S {
  const matching = nodes.filter(({ component }) => component === name);
  if (matching.length !== 1) throw new Error(`Добавь ровно один компонент ${name}.`);
  return schema.parse(propsOf(matching[0]!));
}
