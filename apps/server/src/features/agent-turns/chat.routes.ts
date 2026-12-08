import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { findProject } from "../projects/project.service";
import { decidePermission, readChat, sendChat, undoTurn } from "./chat.service";

const engineSchema = z.enum(["codex", "claude"]);
const send = z.object({
  text: z.string().trim().min(1).max(100_000),
  render: z.boolean().optional(),
  duration: z.number().positive().max(7200).optional(),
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

let claudeAuth: boolean | undefined;
let checkedAt = 0;
async function claudeAvailable() {
  if (claudeAuth !== undefined && Date.now() - checkedAt < 15_000) return claudeAuth;
  checkedAt = Date.now();
  try {
    const child = Bun.spawn(["claude", "auth", "status", "--json"], {
      stdout: "pipe",
      stderr: "ignore",
      timeout: 5000,
    });
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    claudeAuth = exit === 0 && JSON.parse(output).loggedIn === true;
  } catch {
    claudeAuth = false;
  }
  return claudeAuth;
}

export function registerChatRoutes(api: OpenAPIHono) {
  api.get("/projects/:id/chat/:engine", async (c) => {
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    if (!engine.success || !findProject(id)) return c.notFound();
    const available = engine.data !== "claude" || (await claudeAvailable());
    return c.json({ ...(await readChat(id, engine.data)), available });
  });
  api.post("/projects/:id/chat/:engine/:action", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте чат в Bestgen." }, 403);
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    if (!engine.success || !findProject(id)) return c.notFound();
    try {
      const body = await c.req.json();
      const action = c.req.param("action");
      if (action === "send") {
        if (engine.data === "claude" && !(await claudeAvailable()))
          return c.json({ message: "Claude Code требует локального входа." }, 409);
        const { text, ...options } = send.parse(body);
        return c.json(
          { ...(await sendChat(id, engine.data, text, options)), available: true },
          202,
        );
      }
      if (action === "permission") {
        const { permission, allow } = z
          .object({ permission: z.string(), allow: z.boolean() })
          .parse(body);
        decidePermission(id, engine.data, permission, allow);
        return c.json({ ok: true });
      }
      if (action === "undo") {
        const { turn, force } = z.object({ turn: z.uuid(), force: z.boolean() }).parse(body);
        return c.json(await undoTurn(id, engine.data, turn, force));
      }
      return c.notFound();
    } catch (error) {
      return c.json({ message: error instanceof Error ? error.message : "Сбой чата." }, 422);
    }
  });
}
