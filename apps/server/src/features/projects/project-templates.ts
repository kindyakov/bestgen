import { getHyperframeRuntimeScript } from "@bestgen/hyperframes/compiler";
import { extractCompositionMetadata, insertHtmlBeforeClosing } from "@bestgen/hyperframes/editing";
import { applyTemplatePreset } from "../compositions/motion/source";
import {
  adaptedProjectComposition,
  adaptedProjectTemplates,
  lessonPlayerComposition,
} from "./project-templates/adapted";
import {
  fillTemplate,
  type ProjectTemplateConfig,
  sceneFields,
  templateFieldInfo,
  templateTextSlots,
} from "./project-templates/fields";
import { type ProjectFormat, starterComposition, starterDuration } from "./starter-composition";

const templates = {
  ...adaptedProjectTemplates,
  title: {
    name: "Заставка",
    description: "Название, подзаголовок и финальная плашка.",
    scenes: [
      ["01 / 03", "Новый выпуск", "Название вашего ролика"],
      ["02 / 03", "В центре внимания", "Добавьте подзаголовок или имя автора"],
      ["03 / 03", "Смотрим", "Здесь начинается ваша история"],
    ],
  },
  explainer: {
    name: "Объяснение",
    description: "Три сцены для вопроса, принципа и вывода.",
    scenes: [
      ["ВОПРОС", "Как это работает?", "Начните с вопроса, на который отвечает ролик."],
      ["ПРИНЦИП", "Одна идея за раз", "Объясните её на знакомом примере."],
      ["ВЫВОД", "Что запомнить", "Сформулируйте главное в одном предложении."],
    ],
  },
  figures: {
    name: "Цифры",
    description: "Три карточки для результатов, фактов или статистики.",
    scenes: [
      ["ОХВАТ", "12 480", "Просмотров за первый месяц"],
      ["ДИНАМИКА", "+36%", "К прошлому периоду"],
      ["ИТОГ", "3 из 4", "Зрителей посмотрели до конца"],
    ],
  },
} as const;

export const projectTemplateIds = [
  "starter",
  ...(Object.keys(templates) as (keyof typeof templates)[]),
] as const;
export type ProjectTemplateId = (typeof projectTemplateIds)[number];

export function projectTemplatePosterFile(id: ProjectTemplateId, format: ProjectFormat) {
  return `${id}-${format === "9:16" ? "1080" : "1920"}.webp`;
}

const sceneDuration = 3;

function fieldsFor(id: ProjectTemplateId) {
  if (id !== "starter") {
    const template = templates[id];
    if ("scenes" in template) return sceneFields(template.scenes, id === "figures", sceneDuration);
  }
  return templateTextSlots[id] ?? [];
}

export const projectTemplateCatalog = projectTemplateIds.map((id) => {
  const fields = templateFieldInfo(id, fieldsFor(id));
  if (id === "starter") {
    return {
      id,
      name: "Начальный проект",
      description: "Базовая композиция с двумя текстовыми клипами.",
      duration: starterDuration,
      ...fields,
    };
  }
  const template = templates[id];
  const duration =
    "html" in template
      ? extractCompositionMetadata(template.html).compositionDuration
      : template.scenes.length * sceneDuration;
  if (!duration) throw new Error(`У шаблона «${template.name}» отсутствует длительность.`);
  return {
    id,
    name: template.name,
    description: template.description,
    duration,
    ...fields,
  };
});

export function projectTemplateComposition(id: ProjectTemplateId, format: ProjectFormat) {
  if (id === "starter") return starterComposition(format);
  const template = templates[id];
  if (id === "lesson-player") return lessonPlayerComposition(format);
  if ("html" in template) return adaptedProjectComposition(template.html, format);
  const { name, scenes } = template;
  const portrait = format === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const duration = scenes.length * sceneDuration;
  const clips = scenes
    .map(
      ([label, title, caption], index) => `
    <section class="clip scene" id="scene-${index + 1}" data-start="${index * sceneDuration}" data-duration="${sceneDuration}" data-track-index="0">
      <div class="label">${label}</div>
      <div class="copy">
        <h1>${title}</h1>
        <p>${caption}</p>
      </div>
      <div class="progress" aria-hidden="true"></div>
    </section>`,
    )
    .join("");

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>${name}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; }
    main { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: #161918; }
    .scene { position: absolute; inset: 0; isolation: isolate; overflow: hidden; display: grid; grid-template-rows: auto 1fr auto; padding: 8%; background: var(--paper); color: var(--ink); }
    .scene::before { content: ""; position: absolute; z-index: -1; pointer-events: none; }
    .copy { align-self: center; }
    .label { font: 650 34px/1.2 ui-monospace, monospace; letter-spacing: .12em; }
    h1 { margin: 0; font-size: ${portrait ? 124 : 172}px; line-height: .96; letter-spacing: -.075em; text-wrap: balance; }
    p { max-width: 24em; margin: 36px 0 0; font-size: ${portrait ? 41 : 49}px; line-height: 1.24; }
    .progress { height: 8px; width: var(--progress, 33.333%); background: currentColor; }
    #scene-2 { --progress: 66.667%; }
    #scene-3 { --progress: 100%; }
    .title { --paper: #171a16; --ink: #ecffd6; }
    .title .scene::before { inset: -35% -22% -35% 45%; background: #b7fa45; transform: skewX(-27deg); opacity: .20; }
    .title #scene-2 { --paper: #253828; --ink: #efffc9; }
    .title #scene-3 { --paper: #b7fa45; --ink: #1b2616; }
    .explainer { --paper: #f3eddf; --ink: #26241f; }
    .explainer .scene::before { inset: 8%; border: 2px solid currentColor; border-width: 2px 0; opacity: .35; }
    .explainer .label { margin-top: 33px; }
    .explainer .progress { margin-bottom: 27px; }
    .explainer #scene-2 { --paper: #dddff5; --ink: #23234b; }
    .explainer #scene-3 { --paper: #f3d9b8; --ink: #442720; }
    .figures { --paper: #16172d; --ink: #ffda7d; }
    .figures .scene::before { inset: 0; background: radial-gradient(circle, currentColor 2px, transparent 3px) 0 0 / 49px 49px; mask-image: linear-gradient(135deg, transparent 38%, black); opacity: .34; }
    .figures h1 { font-size: ${portrait ? 166 : 225}px; font-variant-numeric: tabular-nums; }
    .figures #scene-2 { --paper: #1e2341; --ink: #a4baff; }
    .figures #scene-3 { --paper: #263b40; --ink: #a9f6e1; }
  </style>
</head>
<body>
  <main class="${id}" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="${width}" data-height="${height}" data-fps="30" data-no-timeline>
${clips}
  </main>
</body>
</html>
`;
}

export function projectTemplatePreview(id: ProjectTemplateId, format: ProjectFormat) {
  return addTemplateRuntime(projectTemplateComposition(id, format));
}

function addTemplateRuntime(html: string) {
  return insertHtmlBeforeClosing(
    html,
    "body",
    `<script>${getHyperframeRuntimeScript()}</script>\n`,
  );
}

export async function renderProjectTemplate(
  id: ProjectTemplateId,
  format: ProjectFormat,
  config: ProjectTemplateConfig | undefined,
) {
  const html = await fillTemplate(
    id,
    projectTemplateComposition(id, format),
    fieldsFor(id),
    config,
  );
  return applyTemplatePreset(html, config?.motion ?? null);
}

export async function renderTemplatePreview(
  id: ProjectTemplateId,
  format: ProjectFormat,
  config?: ProjectTemplateConfig,
) {
  return config
    ? addTemplateRuntime(await renderProjectTemplate(id, format, config))
    : projectTemplatePreview(id, format);
}
