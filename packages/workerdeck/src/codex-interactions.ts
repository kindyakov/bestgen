import {
  WorkerDeckError,
  type SessionHandleEvents,
  type WorkerDeckClient,
} from "@workerdeck/client";
import type { ChatQuestion } from "./chat";

type Permission = Extract<SessionHandleEvents["event"], { type: "permission_requested" }>;
type Session = Awaited<ReturnType<WorkerDeckClient["getSession"]>>;

export async function clearCodexContext(client: WorkerDeckClient, session: Session) {
  const expectedGeneration = session.conversation ?? 1;
  const reset = await client.newConversation(session.id, { expectedGeneration });
  if (reset.session.id !== session.id || reset.conversation !== expectedGeneration + 1)
    throw new Error("WorkerDeck не подтвердил очистку контекста Codex.");
  let current = reset.session;
  const deadline = Date.now() + 10_000;
  while (current.status === "starting" && Date.now() < deadline) {
    await Bun.sleep(200);
    current = await client.getSession(session.id);
  }
  if (
    (current.conversation !== undefined && current.conversation !== reset.conversation) ||
    (current.status !== "idle" && current.status !== "parked")
  )
    throw new Error("WorkerDeck не подтвердил готовность нового контекста Codex.");
  return current;
}

export function isCodexQuestion(event: Permission) {
  return event.request.toolName === "AskUserQuestion";
}

export function codexQuestion({ request }: Permission): ChatQuestion | undefined {
  const raw = request.input?.questions;
  if (!Array.isArray(raw) || !raw.length) return;
  const questions: ChatQuestion["questions"] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item?.question !== "string" || !item.question.trim() || seen.has(item.question))
      return;
    seen.add(item.question);
    if (item.options != null && !Array.isArray(item.options)) return;
    const options: ChatQuestion["questions"][number]["options"] = [];
    const labels = new Set<string>();
    for (const option of item.options ?? []) {
      if (typeof option?.label !== "string" || !option.label.trim() || labels.has(option.label))
        return;
      labels.add(option.label);
      options.push({
        label: option.label,
        description: typeof option.description === "string" ? option.description : undefined,
      });
    }
    questions.push({
      question: item.question,
      header: typeof item.header === "string" ? item.header : undefined,
      options,
      multiSelect: item.multiSelect === true || undefined,
    });
  }
  return { id: request.id, questions, expiresAt: request.expiresAt };
}

export async function resolveCodexQuestion(
  client: WorkerDeckClient,
  sessionId: string,
  request: ChatQuestion,
  answers?: string[][],
) {
  if (
    answers &&
    (answers.length !== request.questions.length ||
      answers.some(
        (answer, index) =>
          !answer.length ||
          answer.some((value) => !value.trim()) ||
          (answer.length > 1 && !request.questions[index]?.multiSelect),
      ))
  ) {
    throw new Error("Ответьте на каждый вопрос, соблюдая доступное число вариантов.");
  }
  try {
    await client.resolvePermission(
      sessionId,
      request.id,
      answers
        ? {
            behavior: "allow",
            updatedInput: {
              answers: Object.fromEntries(
                request.questions.map(({ question }, index) => [
                  question,
                  answers[index]!.join(", "),
                ]),
              ),
            },
          }
        : { behavior: "deny", message: "Автор пропустил вопросы." },
    );
    return true;
  } catch (error) {
    if (error instanceof WorkerDeckError && error.status === 404) return false;
    throw new Error("Не удалось отправить ответ Codex. Попробуйте ещё раз.", { cause: error });
  }
}
