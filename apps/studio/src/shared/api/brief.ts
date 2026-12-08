import type { paths } from "./schema.generated";
import { apiRequest } from "./request";

type Endpoint = paths["/projects/{id}/brief/{field}"];
export type BriefDocument = Endpoint["get"]["responses"][200]["content"]["application/json"];
export type BriefField = Endpoint["get"]["parameters"]["path"]["field"];

export function readBrief(id: string, field: BriefField) {
  return apiRequest<BriefDocument>(`/projects/${id}/brief/${field}`);
}

export function updateBrief(id: string, field: BriefField, document: BriefDocument) {
  return apiRequest<BriefDocument>(`/projects/${id}/brief/${field}`, "PUT", document);
}
