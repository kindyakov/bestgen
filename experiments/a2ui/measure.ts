const base = "http://127.0.0.1:" + (process.env.BESTGEN_A2UI_PORT ?? "14313");

async function request(path: string, body?: object, method?: string) {
  const response = await fetch(base + path, {
    method: method ?? (body ? "POST" : "GET"),
    ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(135_000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(result));
  return result;
}

const modes = Bun.argv.slice(2);
for (const mode of modes.length ? modes : ["text", "express", "direct"]) {
  const started = Date.now();
  const { id } = await request("/trials", { mode });
  console.log(JSON.stringify({ mode, id }));
  try {
    const first = await request(`/${id}/start`, {});
    const firstMs = Date.now() - started;
    const reply = await request(`/${id}/reply`, {
      choice: "ink",
      comment: "Добавьте крупные подписи.",
    });
    console.log(
      JSON.stringify({
        mode,
        id,
        firstMs,
        milliseconds: Date.now() - started,
        firstSession: first.sessionId,
        firstThread: first.threadId,
        firstUsage: first.usage,
        replySession: reply.sessionId,
        replyThread: reply.threadId,
        usage: reply.usage,
        publications: reply.attempts,
        messages: reply.messages.length,
        final: reply.chat.messages.filter(({ role }: { role?: string }) => role === "agent").at(-1)
          ?.text,
        model: reply.model,
        effort: reply.reasoningEffort,
      }),
    );
  } catch (error) {
    const state = await request(`/${id}`);
    console.error(JSON.stringify({ mode, id, error: String(error), state }));
    process.exitCode = 1;
  }
}
