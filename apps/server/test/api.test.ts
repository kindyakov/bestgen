import { expect, test } from "bun:test";
import { api } from "../src/api";

test("the published API describes the local health endpoint", async () => {
  const spec = await api.request("/openapi.json");
  expect(spec.status).toBe(200);
  const document = await spec.json();
  expect(document.openapi).toBe("3.1.0");
  expect(document.paths["/health"].get.responses["200"]).toBeDefined();
  for (const [path, method] of [
    ["/preview/{projectId}/{revision}/{file}", "get"],
    ["/preview/{projectId}/{revision}/player-ready", "post"],
    ["/projects/{id}/timeline/{revision}", "get"],
    ["/projects/{id}/timeline", "put"],
    ["/projects/{id}/narration/import", "post"],
    ["/projects/{id}/narration/synthesize", "post"],
    ["/projects/{id}/chat/{engine}", "get"],
    ["/projects/{id}/chat/{engine}/options", "get"],
    ["/projects/{id}/chat/{engine}/send", "post"],
    ["/projects/{id}/chat/{engine}/interrupt", "post"],
    ["/projects/{id}/chat/{engine}/permission", "post"],
    ["/projects/{id}/chat/{engine}/undo", "post"],
    ["/library/open", "post"],
    ["/library/create", "post"],
    ["/library/upload", "post"],
    ["/library/apply", "post"],
    ["/exports/{id}/download", "get"],
  ] as const)
    expect(document.paths[path]?.[method]).toBeDefined();
  const response = await api.request("/health");
  expect(await response.json()).toEqual({ status: "ok" });
});

test("the published API describes WebM status and project file events", async () => {
  const document = await (await api.request("/openapi.json")).json();
  const preview = document.paths["/preview/{projectId}/{revision}/{file}"].get;

  expect(preview.parameters).toContainEqual(
    expect.objectContaining({ name: "status", in: "query", required: false }),
  );
  expect(preview.responses["200"].content).toMatchObject({
    "text/html": { schema: { type: "string" } },
    "video/webm": { schema: { type: "string", format: "binary" } },
    "application/json": {
      schema: { required: ["status"], properties: { status: { enum: ["ready"] } } },
    },
    "*/*": { schema: { type: "string", format: "binary" } },
  });
  expect(preview.responses["202"].content).toMatchObject({
    "application/json": {
      schema: { required: ["status"], properties: { status: { enum: ["preparing"] } } },
    },
  });

  const watch = document.paths["/projects/{id}/watch"].get;
  expect(watch.responses["200"].content).toMatchObject({
    "text/event-stream": { schema: { type: "string" } },
  });
});

test("HTTP diagnostics use the request ID and route template without copying request data", () => {
  const script = `
    import { api } from './apps/server/src/api.ts';
    await api.request('/projects/gone/chat/codex');
    const response = await api.request('/projects/private-project-id/chat/codex/send?token=private-query', {
      method: 'POST',
      headers: { authorization: 'Bearer private-header', 'x-request-id': 'private-client-id', 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'private-body' }),
    });
    process.stderr.write(response.headers.get('x-request-id') ?? '');
  `;
  const processResult = Bun.spawnSync([process.execPath, "-e", script], {
    cwd: `${import.meta.dir}/../../..`,
    env: { ...process.env, BESTGEN_LOG_LEVEL: "warn", BESTGEN_LOG_FILE: "" },
  });
  const output = processResult.stdout.toString();
  expect(processResult.exitCode).toBe(0);
  expect(JSON.parse(output)).toMatchObject({
    component: "http",
    level: 40,
    msg: "http.completed",
    requestId: processResult.stderr.toString(),
    route: "/projects/:id/chat/:engine/:action",
    status: 404,
  });
  expect(processResult.stderr.toString()).toMatch(/^[a-f0-9-]{36}$/);
  expect(output).not.toContain("private-");
});
