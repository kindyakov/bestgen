import {
  WorkerDeckError,
  type SessionHandleEvents,
  type WorkerDeckClient,
} from "@workerdeck/client";
import type { ChatQuestion } from "./chat";

type Permission = Extract<SessionHandleEvents["event"], { type: "permission_requested" }>;
type Session = Awaited<ReturnType<WorkerDeckClient["getSession"]>>;
type ProfileCapabilities = Awaited<
  ReturnType<WorkerDeckClient["getProfile"]>
>["profile"]["capabilities"];

export function supportsCodexCompaction(capabilities: ProfileCapabilities) {
  return (
    capabilities !== undefined &&
    "compactContext" in capabilities &&
    capabilities.compactContext === true
  );
}

export class CompactionUnconfirmed extends Error {}

export async function compactCodexContext(
  client: WorkerDeckClient,
  session: Session,
  options: {
    timeoutMs: number;
    usage: (usage: Session["contextUsage"]) => void;
    attached: (handle: ReturnType<WorkerDeckClient["attach"]>) => void;
  },
) {
  const expectedSdkSessionId = session.sdkSessionId;
  const expectedGeneration = session.conversation ?? 1;
  if (!expectedSdkSessionId) throw new Error("В этом варианте ещё нет контекста Codex.");
  const handle = client.attach(session.id, { afterSeq: session.lastSeq, reconnect: false });
  let sent = false;
  let accepted = false;
  let confirmed = false;
  let completed = false;
  let usage: Session["contextUsage"];
  const result = Promise.withResolvers<void>();
  const lostConfirmation = (message: string) =>
    result.reject(sent ? new CompactionUnconfirmed(message) : new Error(message));
  const timeout = setTimeout(
    () => lostConfirmation("Codex не завершил сжатие контекста вовремя."),
    options.timeoutMs,
  );
  try {
    handle.on("protocolError", (message) => {
      if (accepted) lostConfirmation(message);
      else result.reject(new Error(message));
    });
    handle.on("connectionChange", (connected) => {
      if (!connected) lostConfirmation("Соединение с WorkerDeck прервалось.");
    });
    handle.on("contextCompactionAccepted", () => {
      accepted = true;
      options.attached(handle);
    });
    handle.on("event", (event) => {
      if (!accepted || ("replay" in event && event.replay)) return;
      if (event.type === "session_closed") lostConfirmation("WorkerDeck завершил сеанс Codex.");
      if (event.type === "session_error") lostConfirmation(event.message);
      if (event.type === "context_usage") usage = event.usage;
      if (event.type === "context_compacted" && !event.pending && !event.parentToolUseId)
        confirmed = true;
      if (event.type === "turn_result") {
        if (event.isError)
          result.reject(new Error(event.errors?.join("\n") || "Codex не смог сжать контекст."));
        else if (!confirmed) result.reject(new Error("Codex не подтвердил сжатие контекста."));
        else completed = true;
      }
      // CodexRunner emits the final context_usage after turn_result and before idle.
      if (completed && event.type === "status_changed" && event.status === "idle") {
        options.usage(usage);
        result.resolve();
      }
    });
    handle.on("attached", ({ session: attached, compactContext }) => {
      if (compactContext !== true || typeof handle.compactContext !== "function") {
        lostConfirmation("Шлюз WorkerDeck не поддерживает безопасное сжатие контекста.");
        return;
      }
      if (
        attached?.id !== session.id ||
        attached.sdkSessionId !== expectedSdkSessionId ||
        (attached.conversation ?? 1) !== expectedGeneration
      ) {
        lostConfirmation("Контекст Codex изменился. Повторите команду для текущего контекста.");
        return;
      }
      if (attached.status !== "idle") {
        lostConfirmation("Codex уже выполняет запрос.");
        return;
      }
      if (sent) return;
      timeout.refresh();
      try {
        handle.compactContext(expectedGeneration, expectedSdkSessionId);
        sent = true;
      } catch (error) {
        result.reject(error);
      }
    });
    await result.promise;
  } finally {
    clearTimeout(timeout);
    handle.detach();
  }
}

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
