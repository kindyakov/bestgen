export async function apiRequest<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(`/api/bestgen${path}`, {
    method,
    cache: "no-store",
    ...(body instanceof FormData
      ? { body }
      : body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => undefined);
    throw new Error(details?.message ?? "Локальный сервер Bestgen недоступен.");
  }
  return response.json();
}
