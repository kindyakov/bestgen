export function recognitionNotice(providers?: string[]) {
  if (!providers) return "Провайдер записи неизвестен. Можно использовать только готовые метки.";
  if (!providers.length) return "Используем готовые метки.";
  const names = new Intl.ListFormat("ru").format(providers);
  const destination =
    providers.length === 1
      ? `отправим аудио в ${names}.`
      : `отправим фрагменты в ${names}, каждый своему провайдеру.`;
  return `Если нет готовых меток, ${destination} Распознавание может быть платным.`;
}
