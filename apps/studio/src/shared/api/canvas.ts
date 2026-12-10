import type { OpenProject } from "./projects";
import { apiRequest } from "./request";
import type { paths } from "./schema.generated";

type Patch = paths["/projects/{id}/canvas"]["patch"]["requestBody"]["content"]["application/json"];
export type CanvasTarget = Patch["target"];

export function updateCanvas(project: OpenProject, target: CanvasTarget, change: Patch["change"]) {
  return apiRequest<OpenProject>(`/projects/${project.projectId}/canvas`, "PATCH", {
    revision: project.revision,
    target,
    change,
  } satisfies Patch);
}
