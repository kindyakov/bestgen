import assert from "node:assert/strict";

const base = "http://127.0.0.1:" + (process.env.BESTGEN_A2UI_PORT ?? "14313");
async function request(path: string, method = "GET", data?: object) {
  const response = await fetch(base + path, {
    method,
    ...(data && { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }),
    signal: AbortSignal.timeout(125_000),
  });
  const result = await response.json();
  assert.ok(response.ok, JSON.stringify(result));
  return result;
}

const { id } = await request("/trials", "POST", { mode: "text" });
const result = request(`/${id}/probe`, "POST", {});
const deadline = Date.now() + 35_000;
let before;
while (Date.now() < deadline) {
  before = await request(`/${id}`);
  if (
    before.workerDeckStatus === "running" &&
    before.chat.messages.some(
      (item: { name?: string; status?: string }) =>
        item.name === "CodexCommand" && item.status === "running",
    )
  )
    break;
  await Bun.sleep(200);
}
assert.equal(before?.workerDeckStatus, "running");
const queued = await request(`/${id}/queue`, "POST", {});
assert.equal(queued.queued, true);
assert.match((await request(`/${id}`)).queue, /QUEUE-SENT/);
assert.equal((await request(`/${id}/queue`, "DELETE")).cancelled, true);
assert.equal((await request(`/${id}`)).queue, undefined);
await request(`/${id}/steer`, "POST", {});
const finished = await result;
const final = finished.chat.messages
  .filter(({ role }: { role?: string }) => role === "agent")
  .at(-1)?.text;
console.log(
  JSON.stringify({
    id,
    sessionId: finished.sessionId,
    threadId: finished.threadId,
    turns: finished.turns,
    final,
  }),
);
assert.match(final, /PROBE-END/);
assert.match(final, /STEER-OK/);
assert.doesNotMatch(final, /QUEUE-SENT/);
assert.equal(finished.turns, 1);
