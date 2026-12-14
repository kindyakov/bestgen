export const voiceExampleSamples = [
  {
    sample: "1".repeat(64),
    title: "Низкий тон",
    provider: "demo",
    model: "test-audio",
    voice: "low",
  },
  {
    sample: "2".repeat(64),
    title: "Высокий тон",
    provider: "demo",
    model: "test-audio",
    voice: "high",
  },
  {
    sample: "3".repeat(64),
    title: "Третий образец",
    provider: "demo",
    model: "test-audio",
    voice: "missing",
  },
];

export const voiceExampleSource = `<a2ui>
surface("demo_voices")
$/choice = ""
$/comment = ""
root = PromptCard(title="Выберите голос диктора", children=[
  Badge(label="Демонстрационные тоны", tone="neutral"),
  ${voiceExampleSamples
    .map(
      ({ sample, title, provider, model, voice }) =>
        `Audio(sample="${sample}", title="${title}", provider="${provider}", model="${model}", voice="${voice}")`,
    )
    .join(",\n  ")},
  ChoiceFields(label="Голос диктора", options=[
    ${voiceExampleSamples.map(({ sample, title }) => `{label: "${title}", value: "${sample}"}`).join(",\n    ")}
  ], commentLabel="Пожелание"),
  IconButton(label="Отправить голос", icon="send", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранным голосом."))
])
</a2ui>`;
