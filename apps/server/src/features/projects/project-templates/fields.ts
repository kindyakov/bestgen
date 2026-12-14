import { z } from "@hono/zod-openapi";
import { libraryFolder, readMaterial } from "../../library/library.service";
import { presetId } from "../../compositions/motion/types";
import type { ProjectTemplateId } from "../project-templates";
import { chartExample, chartMarkup, escapeTemplateText } from "./chart";

export const templateLogoTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
} as const;

const fieldId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
export const projectTemplateConfigSchema = z.object({
  motion: presetId.optional(),
  values: z
    .record(fieldId, z.string().max(512))
    .refine((values) => Object.keys(values).length <= 9)
    .optional(),
  logo: z
    .object({
      folder: z.string().min(1).max(1024),
      collectionId: z.uuid(),
      assetId: z.uuid(),
      version: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .optional(),
});
export type ProjectTemplateConfig = z.infer<typeof projectTemplateConfigSchema>;

export const templateFieldSchema = z.object({
  id: fieldId,
  label: z.string(),
  kind: z.enum(["text", "series"]),
  defaultValue: z.string(),
  maxLength: z.number().int(),
  scene: z.number().int().positive().optional(),
  startTime: z.number().nonnegative().optional(),
});

type Field = z.infer<typeof templateFieldSchema>;
type TextSlot = { field: Field; source: string; offset: number; length: number };

function slot(
  id: string,
  label: string,
  defaultValue: string,
  maxLength: number,
  before = ">",
  after = "<",
  scene?: number,
): TextSlot {
  const escaped = escapeTemplateText(defaultValue);
  return {
    field: { id, label, defaultValue, maxLength, kind: "text", scene },
    source: before + escaped + after,
    offset: before.length,
    length: escaped.length,
  };
}

export function sceneFields(
  scenes: readonly (readonly [string, string, string])[],
  figures: boolean,
  duration: number,
) {
  return scenes.flatMap(([label, title, caption], i) => {
    const scene = i + 1;
    return [
      slot(
        `scene-${scene}-label`,
        figures ? "Показатель" : "Метка",
        label,
        30,
        '<div class="label">',
        "</div>",
        scene,
      ),
      slot(
        `scene-${scene}-title`,
        figures ? "Значение" : "Заголовок",
        title,
        figures ? 16 : 64,
        "<h1>",
        "</h1>",
        scene,
      ),
      slot(`scene-${scene}-caption`, "Подпись", caption, 120, "<p>", "</p>", scene),
    ].map((binding) => ({
      ...binding,
      field: { ...binding.field, startTime: i * duration },
    }));
  });
}

export const templateTextSlots: Partial<Record<ProjectTemplateId, TextSlot[]>> = {
  starter: [
    slot("headline", "Заголовок", "Начальная композиция", 64, "<h1>", "</h1>"),
    slot("opening", "Первая подпись", "Проект готов к монтажу", 120),
    slot("closing", "Вторая подпись", "Вторая половина композиции", 120),
  ],
  "bold-signal": [
    slot("headline", "Заголовок", "Пора показать главное.", 46),
    slot("eyebrow", "Метка", "ПРЕМЬЕРА · НОВЫЙ ВЫПУСК", 34),
  ],
  "light-leak-cinema": [
    slot("headline", "Название", "Свет на исходе", 50),
    slot("caption", "Подпись", "История одного вечера", 70),
    slot("chapter", "Рубрика", "КОРОТКИЙ ФИЛЬМ", 30),
  ],
  "glitch-title": [
    slot("headline", "Заголовок", "Сигнал найден", 42),
    slot("caption", "Подпись", "СВЯЗЬ ВОССТАНОВЛЕНА", 42),
  ],
  "liquid-hero": [
    slot("headline", "Начало заголовка", "Пусть идеи", 35, "<h1>", " <em>"),
    slot("accent", "Акцент", "текут", 24, "<em>", "</em>"),
    slot("ending", "Конец заголовка", "свободно.", 35, "</em> ", "</h1>"),
    slot("caption", "Подпись", "Пространство для историй, которые хочется увидеть.", 100),
    slot("action", "Призыв к действию", "НАЧНЁМ СОЗДАВАТЬ →", 38),
  ],
  "editorial-chart": [
    slot("headline", "Начало заголовка", "Город становится", 45, "<h1>", " <em>"),
    slot("accent", "Акцент", "ближе", 28, "<em>", "</em>"),
    slot("ending", "Конец заголовка", "к велосипедистам", 50, "</em> ", "</h1>"),
    slot("caption", "Подпись графика", "Протяжённость веломаршрутов, условный город, км", 100),
    slot("source", "Источник", "Источник: пример данных", 80),
  ],
  "swiss-grid": [
    slot("headline", "Первая строка", "ГОРОД", 24, "<h1>", "<br />"),
    slot("ending", "Вторая строка", "В ДВИЖЕНИИ", 28, "<br />", "</h1>"),
    slot("caption", "Подпись", "Больше пространства для людей, встреч и новых маршрутов.", 105),
  ],
  "bold-poster": [
    slot("line-one", "Первая строка", "Время", 24),
    slot("line-two", "Акцент", "делать", 24),
    slot("line-three", "Третья строка", "смелее.", 24),
    slot(
      "caption",
      "Подпись",
      "Большие перемены начинаются с одной ясной идеи.",
      105,
      "        ",
      "",
    ),
  ],
  "text-cursor": [
    slot("line-one", "Первая строка", "Начни с идеи.", 38),
    slot("line-two", "Вторая строка", "Создай историю.", 38),
    slot("caption", "Подпись", "Каждое большое видео начинается с первых слов.", 100),
  ],
  "lesson-player": [
    slot("topic", "Тема", "Линейные уравнения", 48),
    slot("timer", "Таймер (мм:сс, − для обратного отсчёта)", "00:00", 7),
  ],
  "logo-outro": [
    slot("headline", "Название", "Точка света", 50),
    slot("caption", "Подпись", "Истории, которые остаются с вами.", 85),
    slot("action", "Призыв к действию", "ДО НОВЫХ ВСТРЕЧ →", 38),
  ],
};

const chartField: Field = {
  id: "series",
  label: "Данные графика",
  defaultValue: chartExample,
  kind: "series",
  maxLength: 512,
};

export function templateFieldInfo(id: ProjectTemplateId, slots: TextSlot[]) {
  return {
    fields: [...slots.map(({ field }) => field), ...(id === "editorial-chart" ? [chartField] : [])],
    supportsLogo: id === "logo-outro",
  };
}

export class TemplateInputError extends Error {}

export async function fillTemplate(
  id: ProjectTemplateId,
  html: string,
  slots: TextSlot[],
  config?: ProjectTemplateConfig,
) {
  if (!config) return html;
  const replacements: { at: number; length: number; next: string }[] = [];
  function replace(old: string | undefined, next: string, offset = 0, length = old?.length ?? 0) {
    const at = old ? html.indexOf(old) : -1;
    if (!old || at < 0 || html.indexOf(old, at + 1) !== -1)
      throw new Error(`Неоднозначная привязка поля шаблона «${id}».`);
    replacements.push({ at: at + offset, length, next });
  }
  for (const [key, value] of Object.entries(config.values ?? {})) {
    if (id === "editorial-chart" && key === chartField.id) {
      if (value !== chartExample) {
        let chart: ReturnType<typeof chartMarkup>;
        try {
          chart = chartMarkup(value);
        } catch (error) {
          throw new TemplateInputError((error as Error).message);
        }
        replace(html.match(/<svg\b[\s\S]*?<\/svg>/)?.[0], chart.svg);
        replace("<strong>×5</strong><span>Рост сети за пять лет</span>", chart.metric);
      }
      continue;
    }
    if (id === "lesson-player" && key === "timer" && !/^[-−]?\d{1,3}:[0-5]\d$/.test(value))
      throw new TemplateInputError("Укажите минуты и секунды, например 12:40 или -05:00.");
    const binding = slots.find(({ field }) => field.id === key);
    if (!binding) throw new TemplateInputError("Это поле недоступно для выбранного шаблона.");
    if (value.length > binding.field.maxLength || /[\r\n\0]/.test(value))
      throw new TemplateInputError(
        `Поле «${binding.field.label}» должно содержать до ${binding.field.maxLength} символов в одной строке.`,
      );
    if (value !== binding.field.defaultValue)
      replace(binding.source, escapeTemplateText(value), binding.offset, binding.length);
  }
  if (config.logo) {
    if (id !== "logo-outro")
      throw new TemplateInputError("Добавить логотип можно в финальную карточку.");
    const { folder, collectionId, assetId, version } = config.logo;
    let data: string;
    try {
      const { asset, bytes } = await readMaterial(
        await libraryFolder(folder),
        collectionId,
        assetId,
        { version, maxBytes: 2 * 1024 * 1024 },
      );
      const ext = asset.filename.split(".").at(-1)?.toLowerCase();
      const mime =
        ext && Object.hasOwn(templateLogoTypes, ext)
          ? templateLogoTypes[ext as keyof typeof templateLogoTypes]
          : undefined;
      if (asset.kind !== "image" || !mime)
        throw new Error("Выберите изображение PNG, JPEG, WebP или SVG.");
      data = `data:${mime};base64,${bytes.toString("base64")}`;
    } catch (error) {
      throw new TemplateInputError(error instanceof Error ? error.message : "Логотип недоступен.");
    }
    replace(
      html.match(/<div class="mark"[^>]*>[\s\S]*?<\/div>/)?.[0],
      `<img class="mark" src="${data}" alt="Логотип" style="object-fit:contain"/>`,
    );
  }
  return replacements
    .sort((a, b) => b.at - a.at)
    .reduce(
      (result, { at, length, next }) => result.slice(0, at) + next + result.slice(at + length),
      html,
    );
}
