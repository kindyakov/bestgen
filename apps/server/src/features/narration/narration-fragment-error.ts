export type NarrationFragmentFailureKind =
  "unknown" | "rate_limit" | "access" | "funds" | "quota" | "model" | "text" | "local";

export class NarrationFragmentError extends Error {
  constructor(
    public readonly kind: NarrationFragmentFailureKind,
    message: string,
    public readonly retryAfterMs = 0,
  ) {
    super(message);
    this.name = "NarrationFragmentError";
  }
}

export function unknownSpeechOutcome(provider?: string) {
  return new NarrationFragmentError(
    "unknown",
    `Исход запроса озвучки${provider ? ` (${provider})` : ""} неизвестен. Повторите только после проверки расходов у провайдера и подтверждения возможного повторного списания.`,
  );
}

export function speechRejection(
  response: Response,
  provider: string,
  reason?: "access" | "funds" | "quota" | "model" | "text",
  providerDelay = 0,
) {
  const { status } = response;
  const header = response.headers.get("retry-after");
  const seconds = Number(header);
  const retryAfter = header
    ? Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(header) - Date.now()
    : 0;
  const delay = Math.max(0, retryAfter || 0, providerDelay);
  const kind =
    reason ??
    (status === 401 || status === 403
      ? "access"
      : status === 402
        ? "funds"
        : status === 404
          ? "model"
          : status === 429
            ? "rate_limit"
            : [400, 413, 415, 422, 451].includes(status)
              ? "text"
              : "unknown");
  const messages = {
    access: "Проверьте API-ключ и доступ к модели в настройках озвучки.",
    funds: "Проверьте баланс и настройки оплаты у провайдера.",
    quota: "Квота исчерпана. Проверьте лимиты и возобновите работу после их обновления.",
    model: "Проверьте доступность выбранной модели и голоса.",
    text: "Проверьте текст, его длину и настройки выбранной модели.",
    rate_limit: "Достигнут лимит запросов. Продолжите работу после паузы.",
    unknown: "Исход запроса неизвестен. Проверьте расходы перед подтверждением повтора.",
  };
  return new NarrationFragmentError(
    kind,
    `${provider} вернул HTTP ${status}. ${messages[kind]}`,
    delay,
  );
}
