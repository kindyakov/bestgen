import type { paths } from "./schema.generated";
import { apiRequest } from "./request";

type Start = paths["/exports"]["post"];
export type ExportState = Start["responses"][202]["content"]["application/json"];

export function beginExport(projectId: string, revision: string) {
  const input: Start["requestBody"]["content"]["application/json"] = { projectId, revision };
  return apiRequest<ExportState>("/exports", "POST", input);
}

export function exportStatus(id: string) {
  return apiRequest<ExportState>(`/exports/${id}`);
}
