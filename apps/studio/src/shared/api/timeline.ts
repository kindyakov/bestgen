import type { OpenProject } from "./projects";
import { apiRequest } from "./request";
import type { paths } from "./schema.generated";

type Edit = paths["/projects/{id}/timeline"]["put"]["requestBody"]["content"]["application/json"];
type Read =
  paths["/projects/{id}/timeline/{revision}"]["get"]["responses"][200]["content"]["application/json"];
export type TimelineChange = Extract<Edit, { changes: unknown[] }>["changes"][number];
export type AuthoredClip = Read["elements"][number];

export function readTimeline(project: OpenProject) {
  return apiRequest<Read>(`/projects/${project.projectId}/timeline/${project.revision}`);
}

type Scenes =
  paths["/projects/{id}/scenes/{revision}"]["get"]["responses"][200]["content"]["application/json"];

export function readSceneTimings({
  projectId,
  revision,
}: Pick<OpenProject, "projectId" | "revision">) {
  return apiRequest<Scenes>(`/projects/${projectId}/scenes/${revision}`);
}

export function updateTimeline(project: OpenProject, changes: TimelineChange[]) {
  return apiRequest<OpenProject>(`/projects/${project.projectId}/timeline`, "PUT", {
    changes,
    revision: project.revision,
  });
}
