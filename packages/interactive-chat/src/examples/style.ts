export const styleExampleSource = `<a2ui>
surface("coast")
$/choice = ""
$/comment = ""
$/asset = ""
$/color = "#5949AD"
root = PromptCard(title="Как оформить видеоэссе «Побережье»?", children=[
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
])
</a2ui>`;
