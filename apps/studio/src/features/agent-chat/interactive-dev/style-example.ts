import type { InteractiveResources } from "../interactive/surface-interaction";

const poster = "/project-template-previews/bold-poster-1920.webp";
const editorial = "/project-template-previews/editorial-chart-1920.webp";
const swiss = "/project-template-previews/swiss-grid-1920.webp";
const mockup = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
body{min-height:100vh;margin:0;display:grid;place-content:center;background:#e8e1c8;color:#274239;text-align:center;padding:1rem;box-sizing:border-box}
span{font:700 clamp(.65rem,2.4vw,1.3rem)/1.2 system-ui;letter-spacing:.12em;text-transform:uppercase}
h1{font:700 clamp(1.7rem,9vw,6rem)/1 Georgia;margin:.4em 0}
</style><span>Видеоэссе</span><h1>Побережье</h1></html>`;

export const styleResources: InteractiveResources = {
  media: {
    "image:assets/poster.webp": poster,
    "image:assets/editorial.webp": editorial,
    "image:assets/swiss.webp": swiss,
    "html:assets/coast.html": `data:text/html;charset=utf-8,${encodeURIComponent(mockup)}`,
  },
  assets: [
    { source: "variant", value: "p:assets/poster.webp", label: "Титульный кадр", url: poster },
    {
      source: "library",
      value: "demo:editorial",
      label: "Редакционные макеты · Сетка",
      url: editorial,
    },
  ],
};

export const styleExample = {
  name: "Сравнение трёх концепций",
  components: [
    "Grid",
    "Image",
    "HtmlPreview",
    "AssetPicker",
    "ColorPicker",
    "BeforeAfter",
    "ApplyStyle",
  ],
  source: `<a2ui>
surface("coast")
$/choice = ""
$/comment = ""
$/asset = ""
$/color = "#5949AD"
root = Card(child=Column(children=[
  Text(text="Как оформить видеоэссе «Побережье»?", variant="heading"),
  Grid(children=[
    HtmlPreview(src="assets/coast.html", title="Атлас"),
    Image(src="assets/poster.webp", alt="Афиша", useSelectedAsset=true),
    Image(src="assets/editorial.webp", alt="Редакционный")
  ]),
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"},
    {label: "Афиша", value: "poster"},
    {label: "Редакционный", value: "editorial"}
  ], value=$/choice),
  BeforeAfter(before="assets/editorial.webp", after="assets/swiss.webp", label="Сравнение титров"),
  Grid(children=[
    AssetPicker(label="Изображение", value=$/asset),
    ColorPicker(label="Акцент", value=$/color)
  ]),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить выбор", action=Event("submit", {choice: $/choice, comment: $/comment, color: $/color, asset: $/asset}, userMessage="Продолжи с выбранной концепцией.")),
  ApplyStyle(styles={atlas: "Мелованная бумага, наборная типографика.", poster: "Крупный шрифт, яркие плашки.", editorial: "Строгая сетка и контрастная типографика."})
]))
</a2ui>`,
};
