import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  projectTemplateComposition,
  projectTemplateIds,
  projectTemplatePosterFile,
} from "../apps/server/src/features/projects/project-templates";
import { projectFormats } from "../apps/server/src/features/projects/starter-composition";

export const templatePosterDirectory = fileURLToPath(
  new URL("../apps/studio/public/project-template-previews/", import.meta.url),
);
export const templatePosterManifestPath = join(templatePosterDirectory, "manifest.json");

export function templateSourceHash(html: string) {
  return createHash("sha256").update(html.replaceAll("\r\n", "\n")).digest("hex");
}

export async function collectTemplatePosterManifest() {
  const manifest: Record<string, { source: string; image: string }> = {};
  for (const id of projectTemplateIds) {
    for (const format of projectFormats) {
      const file = projectTemplatePosterFile(id, format);
      const bytes = await Bun.file(join(templatePosterDirectory, file)).arrayBuffer();
      manifest[file] = {
        source: templateSourceHash(projectTemplateComposition(id, format)),
        image: createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
      };
    }
  }
  return manifest;
}
