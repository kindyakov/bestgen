import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { findProject, openProject } from "../projects/project.service";
import {
  copyMaterial,
  createCollection,
  kind,
  libraryFolder,
  putMaterial,
  readCollections,
} from "./library.service";

const rootSchema = z.object({ folder: z.string() });

export function registerLibraryRoutes(api: OpenAPIHono) {
  api.post("/library/:action", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте библиотеку в Bestgen." }, 403);
    try {
      const action = c.req.param("action");
      if (action === "upload") {
        const values = await c.req.parseBody();
        const target = rootSchema
          .extend({ collectionId: z.uuid(), kind, replaceId: z.uuid().optional() })
          .parse(values);
        const file = values.file;
        if (!(file instanceof File) || file.size > 50 * 1024 * 1024)
          throw new Error("Выберите файл до 50 МБ.");
        const path = await libraryFolder(target.folder);
        return c.json(
          await putMaterial(
            path,
            target.collectionId,
            file.name,
            target.kind,
            new Uint8Array(await file.arrayBuffer()),
            target.replaceId,
          ),
        );
      }
      const body = await c.req.json();
      const folder = await libraryFolder(rootSchema.parse(body).folder);
      if (action === "open")
        return c.json({ folder, collections: (await readCollections(folder)).collections });
      if (action === "create")
        return c.json(
          await createCollection(folder, z.string().trim().min(1).max(100).parse(body.name)),
        );
      if (action === "apply") {
        const { projectId, collectionId, assetId } = z
          .object({ projectId: z.string(), collectionId: z.uuid(), assetId: z.uuid() })
          .parse(body);
        const project = findProject(projectId);
        if (!project) return c.json({ message: "Откройте проект заново." }, 404);
        if (folder === project.folder) throw new Error("Для библиотеки выберите отдельную папку.");
        const copied = await copyMaterial(folder, project.folder, collectionId, assetId);
        return c.json({ ...copied, project: await openProject(project.folder) });
      }
      return c.notFound();
    } catch (error) {
      return c.json({ message: error instanceof Error ? error.message : "Сбой библиотеки." }, 422);
    }
  });
}
