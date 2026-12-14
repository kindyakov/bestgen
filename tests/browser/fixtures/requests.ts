import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { HTTPRequest } from "puppeteer-core";
import { api } from "../../../apps/server/src/api";
import type { ChatState } from "../../../packages/workerdeck/src/chat";
import { narrationResponse } from "../narration/studio-catalog";

export const chatImageFixture = "fa000000-0000-4000-8000-000000000001.png";
export const fixturePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLuoAAAAASUVORK5CYII=",
  "base64",
);
export const idleChat: ChatState & { available: boolean } = {
  available: true,
  running: false,
  messages: [],
};

export function holdRequest() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { wait: promise, release: resolve };
}

export type FixtureGates = {
  open: Promise<void>;
  preview: Promise<void>;
  disconnectOnce?: boolean;
  afterRefresh?: (project: { previewUrl: string }) => Promise<void>;
};

export async function fixtureResponse(
  request: HTTPRequest,
  path: string,
  folder: string,
  chat: ChatState,
  gates?: FixtureGates,
): Promise<Response> {
  if (
    request.method() === "GET" &&
    (path === "/motion" ||
      path === "/projects/templates" ||
      path.startsWith("/projects/templates/"))
  ) {
    return api.request(path + new URL(request.url()).search);
  }
  if (path === "/projects/open" && request.method() === "POST") {
    const body = await request.fetchPostData();
    const requested = JSON.parse(body ?? "{}").folder;
    const root = await realpath(folder);
    const target =
      typeof requested === "string" ? await realpath(requested).catch(() => undefined) : undefined;
    assert.ok(
      target !== undefined &&
        (relative(root, target) === "" ||
          relative(join(root, ".bestgen", "variants"), dirname(target)) === ""),
      "Only the isolated fixture can be opened",
    );
    await gates?.open;
    const response = await api.request(path, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    });
    if (gates?.afterRefresh) assert.equal(JSON.parse(body ?? "{}").refreshOnly, true);
    if (response.ok && gates?.afterRefresh && JSON.parse(body ?? "{}").refreshOnly)
      await gates.afterRefresh(await response.clone().json());
    return response;
  }
  if (path.endsWith("/variants") && /^(GET|POST)$/.test(request.method())) {
    return api.request(path, {
      method: request.method(),
      body: request.method() === "POST" ? await request.fetchPostData() : undefined,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (path.endsWith("/variant") && /^(PATCH|DELETE)$/.test(request.method())) {
    return api.request(path, {
      method: request.method(),
      body: request.method() === "PATCH" ? await request.fetchPostData() : undefined,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "GET" && path.endsWith("/chat/codex")) {
    const body = JSON.stringify(chat);
    const etag = `"fixture-chat-${Bun.hash(body)}"`;
    if (request.headers()["if-none-match"] === etag)
      return new Response(null, { status: 304, headers: { ETag: etag } });
    return new Response(body, {
      headers: { ETag: etag, "Content-Type": "application/json" },
    });
  }
  if (request.method() === "GET" && path.endsWith("/chat/codex/options")) {
    if (chat.contextUsage) {
      return Response.json({
        models: [
          { value: "fixture-model", displayName: "Тестовая модель" },
          { value: "fixture-alternative", displayName: "Вторая тестовая модель" },
        ],
        model: "fixture-model",
        accepts: ["image/png"],
        reasoningEfforts: [],
        skills: [{ name: "motion", description: "Анимация" }],
      });
    }
    return Response.json({ models: [], accepts: [], reasoningEfforts: [], skills: [] });
  }
  if (request.method() === "GET" && path.endsWith(`/chat/codex/images/${chatImageFixture}`)) {
    return new Response(fixturePng, { headers: { "Content-Type": "image/png" } });
  }
  if (request.method() === "GET" && path.includes("/chat/codex/images/")) {
    return new Response(null, { status: 404 });
  }
  if (request.method() === "POST" && path.endsWith("/explorer")) {
    return Response.json({ opened: true });
  }
  if (request.method() === "POST" && path.endsWith("/images")) {
    const form = new FormData();
    form.set("file", new File([fixturePng], "dropped.png", { type: "image/png" }));
    return api.request(path, {
      method: "POST",
      headers: { Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030" },
      body: form,
    });
  }

  if (path.includes("/narration/")) {
    const response = await narrationResponse(request, path);
    if (response) return response;
  }
  if (
    request.method() === "POST" &&
    path.startsWith("/preview/") &&
    path.endsWith("/player-ready")
  ) {
    return api.request(path, {
      method: "POST",
      body: await request.fetchPostData(),
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030",
      },
    });
  }
  if (request.method() === "PUT" && path.includes("/brief/")) {
    return api.request(path, {
      method: "PUT",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "PUT" && path.endsWith("/timeline")) {
    return api.request(path, {
      method: "PUT",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "PATCH" && path.endsWith("/canvas")) {
    return api.request(path, {
      method: "PATCH",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "POST" && path.endsWith("/chat/codex/send")) {
    return Response.json(chat, { status: 202 });
  }
  if (
    request.method() === "GET" &&
    (path.startsWith("/preview/") ||
      path.includes("/timeline/") ||
      path.includes("/scenes/") ||
      path.includes("/brief/"))
  ) {
    if (path.startsWith("/preview/") && path.endsWith("/index.html")) await gates?.preview;
    return api.request(path + new URL(request.url()).search);
  }
  throw new Error(`Unexpected fixture request: ${request.method()} ${path}`);
}
