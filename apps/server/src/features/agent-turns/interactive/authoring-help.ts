import { ComponentPruningTransformer, SkillGenerator } from "@a2ui/agent";
import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { reviewExample } from "@bestgen/interactive-chat/examples/review";
import { storyboardExample } from "@bestgen/interactive-chat/examples/storyboard";
import { styleExampleSource } from "@bestgen/interactive-chat/examples/style";
import { voiceExampleSource } from "@bestgen/interactive-chat/examples/voice";
import { expressFormat } from "./compile-surface";
import { authoringCatalog } from "./macros";

const examples = {
  style: ["Сравнить три концепции оформления", styleExampleSource],
  animation: ["Настроить движение для сцены", animationExample],
  voice: ["Прослушать готовые образцы и выбрать голос", voiceExampleSource],
  review: ["Отправить только одобренные правки", reviewExample],
  storyboard: ["Оставить замечание к сцене раскадровки", storyboardExample],
} as const;

const sdk = new SkillGenerator(expressFormat.createFormat([authoringCatalog]));

export function uiAuthoringHelp(source: string) {
  const request: unknown = JSON.parse(source);
  if (
    !Array.isArray(request) ||
    request.length > 2 ||
    request.some((value) => typeof value !== "string")
  )
    throw new Error("Укажи команду справки и, при необходимости, один аргумент.");
  const [command, name] = request as string[];
  switch (command) {
    case "--syntax":
      return sdk.generateCoreSkill({ name: "bestgen-ui-express" }).toMarkdown();
    case "--components":
      return [...authoringCatalog.components.keys()].join("\n");
    case "--catalog": {
      if (name && !authoringCatalog.components.has(name))
        throw new Error(
          `Неизвестный компонент или макрос «${name}». Список доступен через --components.`,
        );
      const catalog = name
        ? new ComponentPruningTransformer([name]).transform(authoringCatalog)
        : authoringCatalog;
      const generator = name ? new SkillGenerator(expressFormat.createFormat([catalog])) : sdk;
      return generator
        .generateCatalogSkill({ name: "bestgen-ui-catalog", includeExamples: false })
        .toMarkdown();
    }
    case "--examples":
      return Object.entries(examples)
        .map(([key, [title]]) => `${key} — ${title}`)
        .join("\n");
    case "--example":
      if (name && Object.hasOwn(examples, name)) return examples[name as keyof typeof examples][1];
      throw new Error(`Неизвестный пример «${name ?? ""}». Список доступен через --examples.`);
    default:
      throw new Error(`Неизвестная команда «${command ?? ""}». Справка доступна через --help.`);
  }
}

export function uiSkill(helper: string) {
  const command = `bun "${helper}"`;
  return `---
name: bestgen-ui
description: Интерактивные карточки Bestgen для сравнения, выбора и настройки видео.
---

# bestgen-ui

Выбери формат по запросу автора. Карточка подходит, когда нужно сравнить материалы, попробовать настройки или собрать несколько связанных ответов. На простой вопрос отвечай текстом. Если продолжение зависит от решения автора, опубликуй карточку и заверши ход. Автор может ответить текстом.

## Команды

- \`${command} --examples\` показывает пять сценариев. Например, \`${command} --example storyboard\` выводит исходник Express. Сохрани нужный пример в файл рядом с командой, подставь данные текущего запроса и передай файл в \`${command} <файл>\`.
- \`${command} --components\` показывает имена компонентов и макросов. \`${command} --catalog Text\` показывает свойства одного компонента. Без имени \`--catalog\` показывает все свойства. \`--syntax\` выводит синтаксис Express.
- \`${command} --voice-samples\` показывает готовые образцы. \`${command} close <surfaceId>\` закрывает активную карточку.

## Вёрстка и действия

Для Card и Button можно указать цвет темы или HEX, размер, отступы и скругление. Точные значения покажет справка компонента.

Готовый пример и справка одного компонента обычно достаточны. Используй \`PromptCard(title=…, children=[…])\` для заголовка и тела и \`ChoiceFields(label=…, options=[…], commentLabel=…)\` для списка и комментария. Те же компоненты можно расположить отдельно. Используй Column для последовательного чтения и Grid для нескольких равноправных материалов. Оставляй короткие подписи, полные названия и разумное число вариантов для узкой панели. Используй тему Studio и проверяй читаемость акцентных цветов.

При публикации укажи уникальный \`surfaceId\` и одну поверхность в блоке \`<a2ui>\`. Используй устойчивые ID для вариантов и компонентов, к которым вернёшься. Кнопка должна иметь уникальное имя события. Передавай значения из локальных привязок в контекст \`Event\`. Запиши полное поручение в \`userMessage\`: автор увидит его и параметры перед отправкой. \`final=false\` оставляет карточку активной для следующего ответа. Прямое изменение документа «Стиль ролика» доступно через \`ApplyStyle\`: ключи совпадают с вариантами, Studio показывает операцию и целевой вариант.

## Данные примеров

- **style** — замени демонстрационные пути существующими относительными путями к материалам варианта. Для Image и BeforeAfter подходят PNG, JPEG, WebP и AVIF, для HtmlPreview — статичный HTML. Bestgen сохраняет снимки при публикации. AssetPicker возвращает материал из варианта или выбранной библиотеки. Начальные \`$/choice\`, \`$/comment\` и \`$/asset\` пустые, \`$/color\` содержит HEX из шести цифр. Передавай привязки всех показанных полей в Event.
- **animation** — возьми реальный ID из команды монтажа \`list_scenes\`. У Slider и NumberField должны совпадать границы, шаг и \`$/duration\`. Укажи направление из left, right, up, down и используй Switch для плавности. Event передаёт duration, direction и smooth.
- **voice** — подставь записи из \`--voice-samples\`, целиком сохраняя sample, provider, model и voice. Значение RadioGroup равно sample, а подпись совпадает с title компонента Audio. Прослушивание локальное. Если готовых образцов мало, уточни выбор текстом.
- **review** — свяжи каждый Checkbox со своим \`$/approved/<id>\`, начальные значения false. Отправляй \`approved: $/approved\`. Пустой список автор отправить не сможет.
- **storyboard** — возьми ID из \`list_scenes\`. У Tabs и ScenePreview одна привязка \`$/sceneId\`. Инициализируй её одним ID, а комментарий оставь пустым. TextField сохраняет ввод по сценам, Event отправляет sceneId и comment. Video принимает относительный путь к готовому MP4 или WebM варианта. Добавляй его при наличии файла.

## Обновление

Чтобы обновить снимок материала, передай его компонент заново с тем же ID и путём.

Для активной карточки используй \`surface("тот_же_id", update=true)\` и передай только изменившиеся компоненты с прежними ID. Оставляй привязки неизменными, чтобы сохранить ввод. При ошибке прочитай причину и исправь описание. Если публикация по-прежнему не проходит, передай варианты обычным текстом.
`;
}
