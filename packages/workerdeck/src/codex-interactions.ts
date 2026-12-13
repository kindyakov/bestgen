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

export function codexQuestion({ request, byPolicy }: Permission): ChatQuestion | undefined {
  if (byPolicy || !Array.isArray(request.input.questions)) return;
  const questions = request.input.questions.flatMap((item) => {
    if (typeof item?.question !== "string" || !item.question.trim()) return [];
    const options = Array.isArray(item.options)
      ? (item.options as ({ label?: unknown; description?: unknown } | null)[]).flatMap((option) =>
          typeof option?.label === "string" && option.label.trim()
            ? [
                {
                  label: option.label,
                  description:
                    typeof option.description === "string" ? option.description : undefined,
                },
              ]
            : [],
        )
      : [];
    return [
      {
        question: item.question,
        header: typeof item.header === "string" ? item.header : undefined,
        options,
        multiSelect: item.multiSelect === true || undefined,
      },
    ];
  });
  if (questions.length) return { id: request.id, questions, expiresAt: request.expiresAt };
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
          !answer.length || (answer.length > 1 && !request.questions[index]?.multiSelect),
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
