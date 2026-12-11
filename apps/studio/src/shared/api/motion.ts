import type { OpenProject } from "./projects";
import { apiRequest } from "./request";
import type { paths } from "./schema.generated";

type Catalog = paths["/motion"]["get"]["responses"][200]["content"]["application/json"];
type Edit = paths["/projects/{id}/motion"]["post"]["requestBody"]["content"]["application/json"];
export type MotionChange = Edit["change"];
export type MotionEffect = Catalog["effects"][number];
export type PresetId = NonNullable<Extract<MotionChange, { kind: "preset" }>["effect"]>;

export async function readMotionCatalog() {
  return (await apiRequest<Catalog>("/motion")).effects;
}

export function updateMotion(project: OpenProject, change: MotionChange, preview: boolean) {
  return apiRequest<OpenProject>(`/projects/${project.projectId}/motion`, "POST", {
    revision: project.revision,
    change,
    preview,
  });
}
