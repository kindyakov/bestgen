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

export function speechRejectionReason(value: string) {
  if (
    /api[_ -]?key[_ -]?(?:invalid|expired)|invalid[_ -]?api[_ -]?key|permission_denied/i.test(value)
  )
    return "access";
  if (
    /insufficient[_ -]?(?:balance|funds|credits)|payment_required|billing_not_enabled|out_of_credits/i.test(
      value,
    )
  )
    return "funds";
  if (/per[_ -]?day|daily[_ -]?quota|quota[_ -]?exceeded|limit[_ -]?per[_ -]?day/i.test(value))
    return "quota";
  if (/model[_ -]?(?:not_found|unavailable|not_supported)|unsupported_model/i.test(value))
    return "model";
  if (/safety|content[_ -]?policy|blocked[_ -]?text|prohibited_content/i.test(value)) return "text";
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
