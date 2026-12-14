import type { Format } from "./protocol";
type Mode = "text" | Format;

const brief =
  "Синтетический ролик «Как вода путешествует», для школьников, 20 секунд, 16:9. " +
  "В кадре источник в горах, река и море. Предложи три концепции: glacier (холодная карта), " +
  "ink (иллюстрированный атлас), sunlight (тёплая фотоистория). Для каждой дай название и описание " +
  "в одном коротком предложении. Попроси выбрать один вариант и оставить комментарий. " +
  "Ничего не меняй в проекте.";

export function firstPrompt(mode: Mode) {
  if (mode === "text") return brief + " Используй обычный текст.";
  return (
    brief +
    " Покажи выбор интерактивной карточкой A2UI. Прочитай справку командой bun .bestgen-a2ui/publish.mjs --help. " +
    "Создай одну поверхность concepts, компонент root, три описания Text, ChoicePicker, TextField и кнопку отправки. " +
    "Оставь роль single-choice для ChoicePicker, привяжи его к /selected (массив строк), TextField к /comment. " +
    "Действие кнопки select с контекстом {choice: привязка /selected, comment: привязка /comment}. " +
    "Текст результата выбранного варианта после ответа появится в компоненте status (Text), размести его в карточке. " +
    `Запиши полный блок ${mode === "express" ? "A2UI Express" : "A2UI Direct JSON"} в .bestgen-a2ui/input.txt и вызови bun .bestgen-a2ui/publish.mjs .bestgen-a2ui/input.txt. ` +
    "Если сервер отклоняет, исправь и повтори. Заверши ход кратким ответом."
  );
}

export function replyPrompt(mode: Mode, choice: string, comment: string) {
  if (
    !["glacier", "ink", "sunlight"].includes(choice) ||
    typeof comment !== "string" ||
    comment.length > 300
  )
    throw new Error("Choose one of the three concepts and supply a short comment");
  const task = `Выбор автора ${JSON.stringify({ choice, comment })}. Ответь по-русски, дословно повторив код концепции и комментарий.`;
  if (mode === "text") return task;
  return (
    task +
    " Обнови текст компонента status существующей поверхности concepts, сохрани прочие узлы. " +
    "Запиши блок обновления в .bestgen-a2ui/input.txt и вызови bun .bestgen-a2ui/publish.mjs .bestgen-a2ui/input.txt. " +
    "Если сервер отклоняет, исправь и повтори. Дай также обычный текстовый ответ."
  );
}
