export const animationExample = `<a2ui>
surface("scene_animation")
$/duration = 0.6
$/direction = "right"
$/smooth = false
root = Card(child=Column(children=[
  Text(text="Анимация вступления", variant="heading"),
  Row(motionScene="intro", children=[
    Slider(label="Длительность движения", min=0.2, max=2, step=0.1, value=$/duration),
    NumberField(label="Длительность, с", min=0.2, max=2, step=0.1, value=$/duration)
  ]),
  Select(label="Направление", options=[
    {label: "Вправо", value: "right"}, {label: "Влево", value: "left"},
    {label: "Вверх", value: "up"}, {label: "Вниз", value: "down"}
  ], value=$/direction),
  Switch(label="Плавный ход", value=$/smooth),
  Button(label="Передать настройки", action=Event("submit", {duration: $/duration, direction: $/direction, smooth: $/smooth}, userMessage="Продолжи с выбранной анимацией."))
]))
</a2ui>`;
