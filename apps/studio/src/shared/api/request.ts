export class ApiResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/bestgen${path}`, {
    method,
    signal,
    cache: "no-store",
    ...(body instanceof FormData
      ? { body }
      : body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => undefined);
    throw new ApiResponseError(
      details?.message ?? "Локальный сервер Bestgen недоступен.",
      response.status,
    );
  }
  return response.json();
}
