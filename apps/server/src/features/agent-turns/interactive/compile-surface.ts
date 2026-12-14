import { A2uiGenerator, CatalogConfig, ExpressFormatFactory, SkillGenerator } from "@a2ui/agent";
import { MessageProcessor } from "@a2ui/web_core";
import { animationBindings, animationForm } from "@bestgen/interactive-chat/animation";
import {
  applyStyleAction,
  catalog,
  components,
  hexColor,
  interactiveButtons,
} from "@bestgen/interactive-chat/catalog";
import { reviewBindings, reviewForm } from "@bestgen/interactive-chat/review";
import { storyboardExample } from "@bestgen/interactive-chat/examples/storyboard";
import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { reviewExample } from "@bestgen/interactive-chat/examples/review";
import { surfaceComponents, type InteractiveMessage } from "@bestgen/interactive-chat/message";
import { voiceSamplesIn } from "@bestgen/interactive-chat/voice";

import {
  readStoryboardValues,
  storyboardBindings,
  storyboardForm,
} from "@bestgen/interactive-chat/storyboard";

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
    "Покажи интерактивную карточку, когда ответ нужен для продолжения работы. Запиши один блок A2UI Express на карточку в файл рядом с publish.mjs и передай путь локальной команде. Сохрани ID поверхности уникальным в чате. Если решение должен принять автор, заверши ход. Для выбора с комментарием используй по одному RadioGroup и TextArea, а начальные значения /choice и /comment оставь пустыми. Добавь хотя бы одну кнопку с уникальным именем события. Полное поручение userMessage будет показано автору. Button с final=false отправит уточнение и оставит карточку активной. При ошибке исправь описание или предложи выбор текстом.",
    example,
    "Для настройки анимации укажи ID целевой сцены в Row.motionScene. Slider и NumberField задают длительность одного движения в секундах с одинаковыми границами и шагом. Используй направление из left, right, up, down, а для плавности Switch. Превью показывает движение на демонстрационном элементе. Выбери подходящие границы и начальные значения, обязательно передай все три поля через Event.",
    animationExample,
    "Для выбора голоса получи список готовых образцов командой bun <путь к publish.mjs> --voice-samples. Перенеси в каждый Audio значения sample, provider, model и voice из одной записи. Укажи title и используй его же в RadioGroup, где value равен sample. Размести элементы Audio рядом со списком выбора и отправь choice и comment через Button или IconButton. Прослушивание образцов происходит в Studio.",
    "Для независимого выбора замечаний привяжи каждый Checkbox к отдельному /approved/<id>, инициализируй все значения как false и передай approved: $/approved в каждую кнопку. Для отправки нужно выбрать хотя бы один пункт.",
    reviewExample,
    "Для раскадровки получи идентификаторы через команду монтажа list_scenes. Укажи нужные ID в Tabs.scenes. Bestgen сам показывает названия и порядок сцен из варианта. По одной привязке $/sceneId вкладки и ScenePreview выбирают отрезок монтажа. TextField сохраняет отдельное замечание для каждой сцены. Передавай sceneId и comment в Event. Video может дополнительно показать готовый MP4 или WebM по относительному пути варианта.",
    storyboardExample,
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
    const buttons = interactiveButtons(nodes);
    const events = buttons.map(({ action }) => action.event);
    if (
      !events.length ||
      events.some(({ name }) => name === applyStyleAction) ||
      new Set(events.map(({ name }) => name)).size !== events.length
    )
      throw new Error(
        "Добавь кнопки с уникальными именами событий. Для применения стиля используй ApplyStyle.",
      );
    const initialData = surface.dataModel.get("/");
    const motion = animationForm(nodes);
    const review = reviewForm(nodes);
    const scenes = storyboardForm(nodes);
    if (review) {
      for (const { context } of events) reviewBindings.parse(context);
      if (
        motion ||
        scenes ||
        nodes.some(({ component }) =>
          [
            "RadioGroup",
            "TextArea",
            "ApplyStyle",
            "ColorPicker",
            "AssetPicker",
            "Slider",
            "NumberField",
            "Select",
            "Switch",
            "Audio",
          ].includes(component),
        )
      )
        throw new Error("Не смешивай замечания с другими формами выбора.");
      const initial = review.validate(initialData, true);
      if (initial.selected.length) throw new Error("Изначально замечания должны быть не отмечены.");
    } else if (scenes) {
      for (const { context } of events) storyboardBindings.parse(context);
      oneComponent(nodes, "ScenePreview", components.ScenePreview.schema);
      oneComponent(nodes, "TextField", components.TextField.schema);
      const initial = readStoryboardValues(initialData);
      if (
        motion ||
        !initial ||
        initial.comment ||
        !scenes.includes(initial.sceneId) ||
        nodes.some(({ component }) =>
          ["RadioGroup", "TextArea", "ApplyStyle", "ColorPicker", "AssetPicker", "Audio"].includes(
            component,
          ),
        )
      )
        throw new Error(
          "Инициализируй /sceneId одной из сцен Tabs и оставь /comment пустым. Убери остальные поля выбора.",
        );
    } else if (motion) {
      for (const { context } of events) animationBindings.parse(context);
      if (
        nodes.some(({ component }) =>
          ["RadioGroup", "TextArea", "ApplyStyle", "ColorPicker", "AssetPicker", "Audio"].includes(
            component,
          ),
        )
      )
        throw new Error("Убери отдельные поля выбора из карточки анимации.");
      motion.validate(initialData);
    } else {
      validateChoice(nodes, events, initialData);
    }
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

function validateChoice(
  nodes: ReturnType<typeof surfaceComponents>,
  events: ReturnType<typeof components.Button.schema.parse>["action"]["event"][],
  initialData: Record<string, unknown>,
) {
  if (
    events.some(({ context }) => !("choice" in context)) ||
    nodes.some(
      ({ component }) =>
        component === "Slider" ||
        component === "NumberField" ||
        component === "Select" ||
        component === "Switch",
    )
  )
    throw new Error("Для карточки анимации укажи целевую сцену в Row.motionScene.");
  const choice = oneComponent(nodes, "RadioGroup", components.RadioGroup.schema);
  oneComponent(nodes, "TextArea", components.TextArea.schema);
  const style = nodes.filter(({ component }) => component === "ApplyStyle");
  const assetPicker = nodes.filter(({ component }) => component === "AssetPicker");
  const colorPicker = nodes.filter(({ component }) => component === "ColorPicker");
  const voices = voiceSamplesIn(nodes);
  if (voices.length) {
    if (style.length || assetPicker.length || colorPicker.length)
      throw new Error("Используй отдельную карточку для выбора голоса диктора.");
    const byId = new Map(voices.map((voice) => [voice.sample, voice.title]));
    if (
      byId.size !== voices.length ||
      voices.length !== choice.options.length ||
      choice.options.some(({ value, label }) => byId.get(value) !== label)
    )
      throw new Error(
        "Укажи уникальный Audio с тем же названием и ID для каждого голоса в RadioGroup.",
      );
  }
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
    events.some(
      ({ context }) =>
        Boolean("color" in context && context.color) !== Boolean(colorPicker.length) ||
        Boolean("asset" in context && context.asset) !== Boolean(assetPicker.length),
    )
  )
    throw new Error("Добавь в контекст Button привязки для каждого ColorPicker и AssetPicker.");
  if (new Set(choice.options.map(({ value }) => value)).size !== choice.options.length)
    throw new Error("Задай разные значения вариантов выбора.");
  const fields = [
    "choice",
    "comment",
    ...(assetPicker.length ? ["asset"] : []),
    ...(colorPicker.length ? ["color"] : []),
  ];
  if (
    Object.keys(initialData).some((key) => !fields.includes(key)) ||
    initialData.choice !== "" ||
    initialData.comment !== "" ||
    (assetPicker.length && initialData.asset !== "") ||
    (colorPicker.length && !hexColor.safeParse(initialData.color).success)
  )
    throw new Error(
      "Инициализируй /choice, /comment и /asset пустыми строками, а /color — HEX-цветом.",
    );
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
