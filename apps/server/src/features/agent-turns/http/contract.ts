import { motionDirections } from "@bestgen/interactive-chat/animation";
import {
  hexPattern,
  maxCommentLength,
  maxInteractiveReplyLength,
} from "@bestgen/interactive-chat/catalog";
import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { chatFileLimit } from "@bestgen/workerdeck/attachments";
import { binary, jsonBody, jsonResponse, problem } from "../../../infrastructure/openapi";
import { openProjectSchema } from "../../projects/project.contract";
import { chatImageId } from "../history/chat-images";

export const engineSchema = z.enum(["codex", "claude"]);
export const compact = z.object({ messageId: z.uuid().optional() });
export const send = z.object({
  messageId: z.uuid().optional(),
  text: z.string().trim().max(100_000),
  render: z.boolean().optional(),
  operation: z.enum(["edit", "narrate", "export", "narrate-and-export"]).optional(),
  scene: z.object({ id: z.string().min(1).max(1000), revision: z.string().min(1) }).optional(),
  duration: z.number().positive().max(7200).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  reasoningEffort: z.string().trim().min(1).max(80).nullable().optional(),
  publish: z
    .object({
      folder: z.string(),
      collectionId: z.uuid(),
      file: z.string().min(1),
      kind: z.enum(["style", "image", "audio", "settings"]),
      replaceId: z.uuid().optional(),
    })
    .optional(),
});
import { maxSceneCommentLength, maxSceneIdLength } from "@bestgen/interactive-chat/storyboard";

const choiceValues = z
  .strictObject({
    choice: z.string().regex(/^[A-Za-z0-9_-]{0,80}$/),
    comment: z.string().max(maxCommentLength),
    color: z.string().regex(hexPattern).optional(),
    asset: z.string().max(512).optional(),
  })
  .openapi("InteractiveChoiceValues");
const animationValues = z
  .strictObject({
    duration: z.number(),
    direction: z.enum(motionDirections),
    smooth: z.boolean(),
  })
  .openapi("InteractiveAnimationValues");
const reviewValues = z
  .strictObject({
    approved: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/), z.boolean()),
  })
  .openapi("InteractiveReviewValues");
const storyboardValues = z
  .strictObject({
    sceneId: z.string().min(1).max(maxSceneIdLength),
    comment: z.string().max(maxSceneCommentLength),
  })
  .openapi("InteractiveStoryboardValues");
const interactiveValues = z.union([choiceValues, animationValues, reviewValues, storyboardValues]);
export const interactiveAnswer = z.strictObject({
  messageId: z.uuid(),
  action: z.string().min(1).max(100),
  values: interactiveValues,
  libraryFolder: z.string().min(1).max(2048).optional(),
  shownText: z.string().max(maxInteractiveReplyLength).optional(),
  submissionId: z.uuid().optional(),
});
export const cancelInteractiveAnswer = z.strictObject({
  messageId: z.uuid(),
  deliveryId: z.uuid(),
});
export const closeInteractiveMessage = z.strictObject({ messageId: z.uuid() });
const interactiveSession = z.object({
  sessionId: z.string(),
  conversation: z.number().int().positive(),
});
const interactiveMessage = z
  .object({
    surfaceId: z.string(),
    closed: z.boolean().optional(),
    delivery: z
      .object({
        id: z.uuid(),
        status: z.enum(["queued", "sending", "unknown", "failed"]),
        text: z.string(),
      })
      .optional(),
    session: interactiveSession,
    originSession: interactiveSession.optional(),
    messages: z.array(z.record(z.string(), z.unknown())).openapi({
      description: "Сообщения от агента к рендереру по протоколу A2UI v1.0.",
    }),
    response: interactiveValues.optional(),
    responseAction: z.string().optional(),
    responseAssetLabel: z.string().optional(),
    scenes: z
      .array(z.object({ id: z.string(), name: z.string(), position: z.number().int().positive() }))
      .optional(),
    snapshots: z
      .record(
        z.string(),
        z.union([
          z.object({ mediaId: z.string(), kind: z.enum(["image", "html", "audio"]) }),
          z.object({ unavailable: z.literal(true) }),
        ]),
      )
      .optional(),
  })
  .openapi("InteractiveChatMessage");
export const permission = z.object({ permission: z.string(), allow: z.boolean() });
export const questionAnswer = z.object({
  requestId: z.string().min(1),
  answers: z
    .array(z.array(z.string().min(1)).min(1))
    .min(1)
    .optional(),
});
export const undo = z.object({ turn: z.uuid(), force: z.boolean() });
const toolStatus = z.enum(["running", "settled", "failed"]);
const toolResult = z.object({
  text: z.string(),
  isError: z.boolean(),
  truncated: z.boolean().optional(),
  totalChars: z.number().optional(),
});
const contextUsage = z.object({
  totalTokens: z.number().int().nonnegative(),
  maxTokens: z.number().int().positive(),
  model: z.string().optional(),
});
const chatState = z.object({
  messages: z.array(
    z.union([
      z.object({
        id: z.string(),
        role: z.enum(["author", "agent"]),
        text: z.string(),
        turn: z.string().optional(),
        createdAt: z.number().optional(),
        attachmentNames: z.array(z.string()).optional(),
        interactive: interactiveMessage.optional(),
        attachments: z
          .array(z.object({ name: z.string(), imageId: z.string().optional() }))
          .optional(),
      }),
      z.object({
        id: z.string(),
        kind: z.literal("tool"),
        name: z.string(),
        status: toolStatus,
        input: z.unknown().optional(),
        result: toolResult.optional(),
      }),
      z.object({
        id: z.string(),
        kind: z.literal("result"),
        failed: z.boolean(),
        durationMs: z.number(),
        totalCostUsd: z.number(),
      }),
    ]),
  ),
  running: z.boolean(),
  available: z.boolean(),
  canInterrupt: z.boolean().optional(),
  streamingText: z.string().optional(),
  contextUsage: contextUsage.optional(),
  issue: z.string().optional(),
  reload: z.string().optional(),
  exportId: z.string().optional(),
  permission: z
    .object({ id: z.string(), name: z.string(), description: z.string().optional() })
    .optional(),
  question: z
    .object({
      id: z.string(),
      expiresAt: z.number().optional(),
      questions: z.array(
        z.object({
          question: z.string(),
          header: z.string().optional(),
          options: z.array(z.object({ label: z.string(), description: z.string().optional() })),
          multiSelect: z.boolean().optional(),
        }),
      ),
    })
    .optional(),
  subagents: z
    .array(
      z.object({
        id: z.string(),
        turn: z.string(),
        name: z.string().optional(),
        task: z.string().optional(),
        status: z.enum(["running", "done", "failed", "unknown"]),
        result: z.string().optional(),
      }),
    )
    .optional(),
  undo: z.string().optional(),
});
const chatPoll = chatState.extend({
  cursor: z.string(),
  messages: chatState.shape.messages.optional(),
  changes: z
    .array(
      z.union([
        z.object({
          index: z.number().int().nonnegative(),
          entry: chatState.shape.messages.element,
        }),
        z.object({
          index: z.number().int().nonnegative(),
          status: toolStatus,
          result: toolResult.optional(),
        }),
      ]),
    )
    .optional(),
});
const historyQuery = z.object({
  since: z
    .string()
    .optional()
    .openapi({ description: "Курсор истории чата. Пустая строка запрашивает начальный снимок." }),
});
const params = z.object({ id: z.string(), engine: engineSchema });
export const imageParams = params.extend({ imageId: z.string().regex(chatImageId) });
const notFound = { description: "Проект или агент не найден" };
const failures = {
  403: problem("Запрос не из локальной студии"),
  404: notFound,
  422: problem("Операция чата не выполнена"),
};

export function registerChatContract(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}/images/{imageId}",
    request: { params: imageParams },
    responses: {
      200: {
        description: "Изображение из истории чата",
        content: {
          "image/png": { schema: binary },
          "image/jpeg": { schema: binary },
          "image/webp": { schema: binary },
          "image/gif": { schema: binary },
        },
      },
      404: notFound,
    },
  });
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}",
    request: {
      params,
      query: historyQuery,
      headers: z.object({ "if-none-match": z.string().optional() }),
    },
    responses: {
      200: {
        ...jsonResponse(z.union([chatPoll, chatState]), "Состояние чата и изменения истории"),
        headers: { ETag: { schema: { type: "string" } } },
      },
      304: { description: "Состояние чата и история не изменились" },
      404: notFound,
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/send",
    request: {
      params,
      query: historyQuery,
      body: {
        required: true,
        content: {
          ...jsonBody(send).content,
          "multipart/form-data": {
            schema: z.object({
              payload: z.string().openapi({ description: "JSON с параметрами отправки" }),
              files: z.array(binary).max(chatFileLimit).optional(),
            }),
          },
        },
      },
    },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Запрос принят"),
      409: problem("Требуется установка агента или вход"),
      413: problem("Превышен допустимый размер вложений"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}/options",
    request: { params },
    responses: {
      200: jsonResponse(
        z.object({
          models: z.array(
            z.object({
              value: z.string(),
              displayName: z.string(),
              reasoningEfforts: z.array(z.string()).optional(),
            }),
          ),
          model: z.string().optional(),
          contextUsage: contextUsage.optional(),
          clearContext: z.boolean().optional(),
          compactContext: z.boolean().optional(),
          reasoningEffort: z.string().optional(),
          reasoningEfforts: z.array(z.string()),
          accepts: z.array(z.string()),
          skills: z.array(z.object({ name: z.string(), description: z.string().optional() })),
        }),
        "Доступные модели агента",
      ),
      404: notFound,
      409: problem("Требуется установка агента или вход"),
      503: problem("Настройки WorkerDeck недоступны"),
    },
  });
  for (const [action, schema, title] of [
    ["permission", permission, "Ответ на запрос разрешения"],
    ["question", questionAnswer, "Ответ на уточнение Codex"],
    ["interrupt", z.object({}), "Остановка запроса"],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method: "post",
      path: `/projects/{id}/chat/{engine}/${action}`,
      request: { params, body: jsonBody(schema) },
      responses: { ...failures, 200: jsonResponse(z.object({ ok: z.literal(true) }), title) },
    });
  }
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/clear",
    request: { params, body: jsonBody(z.object({})) },
    responses: { ...failures, 200: jsonResponse(chatState, "Новый контекст Codex") },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/compact",
    request: { params, query: historyQuery, body: jsonBody(compact) },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Сжатие контекста Codex запущено"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/interactive",
    request: { params, query: historyQuery, body: jsonBody(interactiveAnswer) },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Ответ на карточку принят"),
      409: problem("Требуется установка агента или вход"),
      413: problem("Превышен допустимый размер ответа"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/interactive-cancel",
    request: { params, query: historyQuery, body: jsonBody(cancelInteractiveAnswer) },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Поручение удалено из очереди"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/interactive-close",
    request: { params, query: historyQuery, body: jsonBody(closeInteractiveMessage) },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Карточка закрыта"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/undo",
    request: { params, body: jsonBody(undo) },
    responses: {
      ...failures,
      200: jsonResponse(
        z.union([
          z.object({ project: openProjectSchema }),
          z.object({ conflicts: z.array(z.string()) }),
        ]),
        "Результат отмены",
      ),
    },
  });
}
