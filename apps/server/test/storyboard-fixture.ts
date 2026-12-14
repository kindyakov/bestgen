export const storyboardComposition = `<!doctype html><html lang="ru"><body>
<main data-composition-id="main" data-start="0" data-duration="6" data-width="640" data-height="360" data-no-timeline>
  <section id="first-opening" data-hf-id="first-opening" class="clip" data-bestgen-scene="Заставка" data-start="0" data-duration="2" data-track-index="0" style="position:absolute;inset:0;background:#1a529b;color:white"><h1>Первый кадр</h1></section>
  <section id="second-opening" data-hf-id="second-opening" class="clip" data-bestgen-scene="Заставка" data-start="2" data-duration="2" data-track-index="0" style="position:absolute;inset:0;background:#ad3d44;color:white"><h1>Второй кадр</h1></section>
  <section id="unoffered" data-hf-id="unoffered" class="clip" data-bestgen-scene="Титры" data-start="4" data-duration="2" data-track-index="0"><h1>Титры</h1></section>
</main></body></html>`;

export const storyboardCard = `<a2ui>
surface("storyboard")
$/sceneId = "first-opening"
$/comment = ""
root = Card(child=Column(children=[
  Text(text="Раскадровка", variant="heading"),
  Tabs(label="Сцены", scenes=["first-opening", "second-opening"], value=$/sceneId, child=Column(children=[
    ScenePreview(value=$/sceneId),
    TextField(label="Замечание к сцене", value=$/comment)
  ])),
  Button(label="Отправить замечание", action=Event("send_remark", {sceneId: $/sceneId, comment: $/comment}, userMessage="Учти замечание к сцене."))
]))
</a2ui>`;
