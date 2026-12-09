import type { paths } from "./schema.generated";

type OpenOperation = paths["/projects/open"]["post"];
type OpenProjectBody = OpenOperation["requestBody"]["content"]["application/json"];
export type ProjectFormat = NonNullable<OpenProjectBody["format"]>;
export type OpenProject = OpenOperation["responses"][200]["content"]["application/json"];
type PickFolderResult =
  paths["/projects/pick-folder"]["post"]["responses"][200]["content"]["application/json"];

async function postProjectRequest<T>(
  action: "open" | "pick-folder",
  body: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/bestgen/projects/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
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
  format?: ProjectFormat,
  signal?: AbortSignal,
): Promise<OpenProject> {
  const body: OpenProjectBody = { folder, format };
  return postProjectRequest<OpenProject>("open", body, signal);
}

export async function pickProjectFolder(signal?: AbortSignal) {
  return (await postProjectRequest<PickFolderResult>("pick-folder", {}, signal)).folder;
}
