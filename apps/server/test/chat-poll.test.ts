import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatState, ToolChatEntry } from "@bestgen/workerdeck/chat";
import { applyChatResponse } from "../../studio/src/features/agent-chat/connection/chat-poll";
import { api } from "../src/api";
import {
  chatHistoryUpdate,
  trackAppendedMessages,
  trackChangedMessages,
} from "../src/features/agent-turns/history/chat-history";
import {
  readChatImage,
  saveChatAttachments,
} from "../src/features/agent-turns/history/chat-images";
import { readChat } from "../src/features/agent-turns/chat.service";
import { recordToolResults } from "../src/features/agent-turns/execution/tool-activity";
import { openProject } from "../src/features/projects/project.service";

test("chat polls send a tool payload once and merge later results with the original details", () => {
  const patch = "large tool input".repeat(65_536);
  const tool: ToolChatEntry = {
    id: "tool",
    kind: "tool",
    name: "Edit",
    status: "running",
    input: patch,
  };
  const chat: ChatState = {
    running: true,
    messages: [{ id: "author", role: "author", text: "Edit" }],
  };
  const first = chatHistoryUpdate(chat, "");
  const client = applyChatResponse(undefined, { available: true, running: true, ...first });
  chat.messages.push(tool);
  trackAppendedMessages(chat, 1);
  const appended = chatHistoryUpdate(chat, first.cursor);
  const expanded = applyChatResponse(client, {
    available: true,
    running: true,
    ...structuredClone(appended),
  });
  expect(appended.changes).toEqual([{ index: 1, entry: tool }]);

  chat.streamingText = "Стрим";
  const streaming = chatHistoryUpdate(chat, appended.cursor);
  expect(streaming).toEqual({ cursor: appended.cursor });
  const rendered = applyChatResponse(expanded, {
    available: true,
    running: true,
    streamingText: chat.streamingText,
    ...streaming,
  });
  expect(rendered.messages).toBe(expanded.messages);
  expect(rendered.streamingText).toBe("Стрим");

  trackChangedMessages(
    chat,
    recordToolResults(chat.messages, [
      {
        type: "tool_result",
        tool_use_id: tool.id,
        content: "Готово",
      },
    ]),
  );
  const settled = chatHistoryUpdate(chat, appended.cursor);
  expect(settled.changes).toEqual([
    { index: 1, status: "settled", result: { isError: false, text: "Готово" } },
  ]);
  const finished = applyChatResponse(rendered, { available: true, running: false, ...settled });
  expect(finished.messages[1]).toEqual(tool);
  expect(finished.streamingText).toBeUndefined();

  const restarted = chatHistoryUpdate(structuredClone(chat), settled.cursor);
  expect(restarted.messages).toEqual(chat.messages);
  expect(restarted.cursor).not.toBe(settled.cursor);
});

test("chat HTTP polling supports snapshots, empty 304 responses and legacy full history", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-chat-poll-"));
  try {
    const { projectId } = await openProject(folder);
    const path = `/projects/${projectId}/chat/codex`;
    const first = await api.request(`${path}?since=`);
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("no-store");
    const etag = first.headers.get("ETag")!;
    const initial = await first.json();
    expect(initial).toMatchObject({ messages: [], available: true, running: false });
    const current = `${path}?${new URLSearchParams({ since: initial.cursor })}`;
    const unchanged = await api.request(current, { headers: { "If-None-Match": etag } });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");
    expect(await (await api.request(current)).json()).toEqual({
      available: true,
      running: false,
      cursor: initial.cursor,
    });
    expect(
      await (
        await api.request(`${path}?since=stale`, { headers: { "If-None-Match": etag } })
      ).json(),
    ).toEqual(initial);
    expect(await (await api.request(path)).json()).toEqual({
      available: true,
      running: false,
      messages: [],
    });

    const state = await readChat(projectId, "codex");
    state.running = true;
    state.streamingText = "Новый фрагмент";
    state.contextUsage = { totalTokens: 42, maxTokens: 100, model: "test-model" };
    const changed = await api.request(current, { headers: { "If-None-Match": etag } });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("ETag")).not.toBe(etag);
    expect(await changed.json()).toEqual({
      available: true,
      running: true,
      streamingText: state.streamingText,
      contextUsage: state.contextUsage,
      cursor: initial.cursor,
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("chat images are stored privately under generated names and survive a new read", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-chat-images-"));
  try {
    const bytes = Uint8Array.of(137, 80, 78, 71);
    const files = [
      new File([bytes], "кадр 01.png", { type: "image/png" }),
      new File(["notes"], "notes.md", { type: "text/markdown" }),
    ];
    const [image, document] = await saveChatAttachments(directory, files);
    expect(image?.name).toBe("кадр 01.png");
    const imageId = image?.imageId;
    expect(imageId).toBeDefined();
    const saved = await readChatImage(directory, imageId!);
    expect(saved?.type).toBe("image/png");
    expect(new Uint8Array(await saved!.arrayBuffer())).toEqual(bytes);
    expect(document).toEqual({ name: "notes.md" });
    expect(await readChatImage(directory, "../messages.json")).toBeUndefined();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
