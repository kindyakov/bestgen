import { join } from "node:path";

export const styleComparison = `<a2ui>
surface("coast_styles")
$/choice = ""
$/comment = ""
$/asset = ""
$/color = "#5949AD"
root = Card(child=Column(children=[
  Text(text="Как оформить Зарисовки с побережья?", variant="heading"),
  Grid(children=[
    HtmlPreview(src="assets/atlas.html", title="Атлас"),
    HtmlPreview(src="assets/studio.html", title="Студия"),
    HtmlPreview(src="assets/journal.html", title="Дневник")
  ]),
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"},
    {label: "Студия", value: "studio"},
    {label: "Дневник", value: "journal"}
  ], value=$/choice),
  Grid(children=[
    BeforeAfter(before="assets/reference.webp", after="assets/alternate.webp", label="Сравнение заставок"),
    Image(src="assets/reference.webp", alt="Кадр с материалом", useSelectedAsset=true)
  ]),
  Grid(children=[
    AssetPicker(label="Изображение", value=$/asset),
    ColorPicker(label="Акцент", value=$/color)
  ]),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить выбор", action=Event("submit", {choice: $/choice, comment: $/comment, color: $/color, asset: $/asset}, userMessage="Продолжи с выбранной концепцией.")),
  ApplyStyle(styles={atlas: "Мелованная бумага, наборная типографика.", studio: "Крупный шрифт, яркие плашки.", journal: "Мягкий свет, ручные подписи."})
]))
</a2ui>`;

export async function writeStyleComparisonAssets(folder: string) {
  const concepts = [
    {
      slug: "atlas",
      color: "#203933",
      background: "#eee8d7",
      font: "Georgia, serif",
      category: "География",
      title: "На краю моря",
      align: "left",
      accent: "#9b5836",
    },
    {
      slug: "studio",
      color: "#f6f7ff",
      background: "#4031a0",
      font: "Arial, sans-serif",
      category: "Побережье",
      title: "Море в движении",
      align: "left",
      accent: "#facf76",
    },
    {
      slug: "journal",
      color: "#503c35",
      background: "#f3d9ce",
      font: "Georgia, serif",
      category: "Из путевого дневника",
      title: "Место тишины",
      align: "center",
      accent: "#913f54",
    },
  ];
  await Promise.all([
    ...concepts.map(({ slug, color, background, font, category, title, align, accent }) =>
      Bun.write(
        join(folder, "assets", `${slug}.html`),
        `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
* { box-sizing: border-box }
body { margin: 0; min-height: 100vh; display: grid; align-content: center; padding: 7vw; color: ${color}; background: ${background}; text-align: ${align}; font-family: ${font}; }
p { margin: 0 0 4vh; color: ${accent}; font: 700 clamp(9px, 3vw, 22px) / 1.2 Arial, sans-serif; text-transform: uppercase; letter-spacing: .13em; }
h1 { margin: 0; max-width: 12ch; ${align === "center" ? "justify-self:center; font-style:italic;" : ""} font-size: clamp(24px, 10.5vw, 120px); line-height: .96; letter-spacing: -.05em; }
hr { width: 100%; margin: 7vh 0 0; border: 0; border-top: 1px solid currentColor; opacity: .4; }
</style></head><body><p>${category}</p><h1>${title}</h1><hr></body></html>`,
      ),
    ),
    Bun.write(
      join(folder, "assets/reference.webp"),
      Bun.file(
        new URL("../../studio/public/project-template-previews/title-1920.webp", import.meta.url),
      ),
    ),
    Bun.write(
      join(folder, "assets/alternate.webp"),
      Bun.file(
        new URL("../../studio/public/project-template-previews/title-1080.webp", import.meta.url),
      ),
    ),
  ]);
}
