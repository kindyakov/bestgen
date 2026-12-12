import type { paths } from "./schema.generated";

type OpenOperation = paths["/projects/open"]["post"];
type OpenProjectBody = OpenOperation["requestBody"]["content"]["application/json"];
export type ProjectFormat = NonNullable<OpenProjectBody["format"]>;
export type NewProjectOptions = Pick<OpenProjectBody, "format" | "template" | "templateConfig">;
type ProjectTemplates =
  paths["/projects/templates"]["get"]["responses"][200]["content"]["application/json"];
export type ProjectTemplate = ProjectTemplates["templates"][number];
export type ProjectTemplateConfig = NonNullable<OpenProjectBody["templateConfig"]>;
export type ProjectTemplateSelection = { template: ProjectTemplate; config: ProjectTemplateConfig };
export type OpenProject = OpenOperation["responses"][200]["content"]["application/json"];
type VariantsOperation = paths["/projects/{id}/variants"];
type CurrentVariantOperation = paths["/projects/{id}/variant"];
export type ProjectVariant =
  VariantsOperation["get"]["responses"][200]["content"]["application/json"]["variants"][number];
export type CreateVariant = VariantsOperation["post"]["requestBody"]["content"]["application/json"];
type PickFolderResult =
  paths["/projects/pick-folder"]["post"]["responses"][200]["content"]["application/json"];

export function projectFileUrl(previewUrl: string, file: string) {
  return (
    previewUrl.slice(0, previewUrl.lastIndexOf("/") + 1) +
    file.split("/").map(encodeURIComponent).join("/")
  );
}

async function projectRequest<T>(
  action: string,
  body?: object,
  signal?: AbortSignal,
  method = body ? "POST" : "GET",
): Promise<T> {
  const response = await fetch(`/api/bestgen/projects/${action}`, {
    method,
    ...(body && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    signal,
  });
  if (!response.ok) {
    const details = await response.json().catch(() => undefined);
    throw new Error(details?.message ?? "Локальный сервер Bestgen недоступен.");
  }
  return response.json();
}

export async function requestProject(
  folder: string,
  options?: NewProjectOptions,
  signal?: AbortSignal,
): Promise<OpenProject> {
  const body: OpenProjectBody = { folder, ...options };
  return projectRequest<OpenProject>("open", body, signal);
}

export function refreshProject(folder: string, signal: AbortSignal) {
  const body: OpenProjectBody = { folder, refreshOnly: true };
  return projectRequest<OpenProject>("open", body, signal);
}

export async function requestProjectTemplates(signal: AbortSignal) {
  return (await projectRequest<ProjectTemplates>("templates", undefined, signal)).templates;
}

export async function pickProjectFolder(signal?: AbortSignal) {
  return (await projectRequest<PickFolderResult>("pick-folder", {}, signal)).folder;
}

export async function requestProjectVariants(id: string, signal?: AbortSignal) {
  return (await projectRequest<{ variants: ProjectVariant[] }>(`${id}/variants`, undefined, signal))
    .variants;
}

export function requestCreateVariant(id: string, input: CreateVariant) {
  return projectRequest<OpenProject>(`${id}/variants`, input);
}

export function requestRenameVariant(id: string, name: string) {
  type Result = CurrentVariantOperation["patch"]["responses"][200]["content"]["application/json"];
  return projectRequest<Result>(`${id}/variant`, { name }, undefined, "PATCH");
}

export function requestDeleteVariant(id: string) {
  return projectRequest<OpenProject>(`${id}/variant`, undefined, undefined, "DELETE");
}

export function reportPreviewReady(projectId: string, revision: string, loadMs: number) {
  void fetch(`/api/bestgen/preview/${projectId}/${revision}/player-ready`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "html", loadMs }),
    keepalive: true,
  }).catch(() => undefined);
}
