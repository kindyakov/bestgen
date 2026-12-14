import {
  lessonContract,
  lessonClock,
  insertHtmlBeforeClosing,
  updateCompositionFrame,
} from "@bestgen/hyperframes/editing";
import boldPoster from "./bold-poster/index.html" with { type: "text" };
import boldSignal from "./bold-signal/index.html" with { type: "text" };
import editorialChart from "./editorial-chart/index.html" with { type: "text" };
import glitchTitle from "./glitch-title/index.html" with { type: "text" };
import desktop from "./lesson-player/desktop.html" with { type: "text" };
import controls from "./lesson-player/controls.html" with { type: "text" };
import engine from "./lesson-player/engine.html" with { type: "text" };
import rigs from "./lesson-player/rigs.json";
import lesson from "./lesson-player/index.html" with { type: "text" };
import mobile from "./lesson-player/mobile.html" with { type: "text" };
import license from "./html-video-LICENSE.txt" with { type: "text" };
import lightLeakCinema from "./light-leak-cinema/index.html" with { type: "text" };
import liquidHero from "./liquid-hero/index.html" with { type: "text" };
import logoOutro from "./logo-outro/index.html" with { type: "text" };
import swissGrid from "./swiss-grid/index.html" with { type: "text" };
import textCursor from "./text-cursor/index.html" with { type: "text" };
import type { ProjectFormat } from "../starter-composition";

// Bun's HTML declaration describes its default loader. These imports use the text loader.
function htmlText(source: unknown): string {
  if (typeof source !== "string") throw new Error("Исходник шаблона должен быть текстом HTML.");
  return source;
}

export const adaptedProjectTemplates = {
  "bold-signal": {
    name: "Яркий анонс",
    description: "Контрастная карточка для премьеры или новой главы.",
    html: htmlText(boldSignal),
  },
  "light-leak-cinema": {
    name: "Кинотитр",
    description: "Зерно, тёплая засветка и титры короткого фильма.",
    html: htmlText(lightLeakCinema),
  },
  "glitch-title": {
    name: "Глитч-титр",
    description: "Смещение цветов и помехи для технологичной заставки.",
    html: htmlText(glitchTitle),
  },
  "liquid-hero": {
    name: "Северное сияние",
    description: "Движущийся градиент для презентации или анонса.",
    html: htmlText(liquidHero),
  },
  "editorial-chart": {
    name: "Линейный график",
    description: "Редакционная карточка с анимированной линией и подписями.",
    html: htmlText(editorialChart),
  },
  "swiss-grid": {
    name: "Швейцарская сетка",
    description: "Типографская сетка для показателей и кратких подписей.",
    html: htmlText(swissGrid),
  },
  "bold-poster": {
    name: "Типографский плакат",
    description: "Крупная цифра и выразительный заголовок.",
    html: htmlText(boldPoster),
  },
  "text-cursor": {
    name: "Печатный текст",
    description: "Текст появляется посимвольно, как в терминале.",
    html: htmlText(textCursor),
  },
  "logo-outro": {
    name: "Финальная карточка",
    description: "Знак собирается из фигур, затем появляются название и подпись.",
    html: htmlText(logoOutro),
  },
  "lesson-player": {
    name: "Плеер урока",
    description: "Два пустых слайда с Бестичем и панелью управления уроком.",
    html: htmlText(lesson),
  },
} as const;

function frame(html: string, format: ProjectFormat) {
  return format === "9:16"
    ? updateCompositionFrame(html, { format, width: 1080, height: 1920 })
    : html;
}

export function lessonPlayerComposition(format: ProjectFormat) {
  const [before, after] = htmlText(format === "9:16" ? mobile : desktop).split("<!-- slides -->");
  if (!before || !after) throw new Error("В плеере урока отсутствует область слайдов.");
  return frame(adaptedProjectTemplates["lesson-player"].html, format)
    .replace("<!-- player -->", () => before)
    .replace("<!-- /player -->", () => after)
    .replace(
      "</main>",
      () =>
        "</main>\n" +
        htmlText(controls).replace("/* clock */ null", () => lessonClock.toString()) +
        htmlText(engine)
          .replace("/* contract */ {}", () => JSON.stringify(lessonContract))
          .replace("/* rigs */ {}", () => JSON.stringify(rigs)),
    );
}

export function adaptedProjectComposition(html: string, format: ProjectFormat) {
  const composition = frame(html, format);
  return insertHtmlBeforeClosing(
    composition,
    "html",
    `<!-- html-video · Apache-2.0\n${license.trim()}\n-->\n`,
  );
}
