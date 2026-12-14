export const storyboardExample = `<a2ui>
surface("storyboard")
$/sceneId = "opening-a"
$/comment = ""
root = Card(child=Column(children=[
  Text(text="Раскадровка", variant="heading"),
  Icon(name="film", label="Материалы варианта"),
  Tabs(label="Сцены", scenes=["opening-a", "opening-b"], value=$/sceneId, child=Column(children=[
    ScenePreview(value=$/sceneId),
    TextField(label="Замечание к сцене", value=$/comment)
  ])),
  Video(label="Черновой монтаж", src="assets/rough-cut.webm"),
  Progress(label="Готовность чернового монтажа", value=67),
  Button(label="Отправить замечание", action=Event("send_remark", {sceneId: $/sceneId, comment: $/comment}, userMessage="Учти замечание к сцене."))
]))
</a2ui>`;
