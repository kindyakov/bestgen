import type { OpenProject } from "./projects";
import { apiRequest } from "./request";

export type TimelineChange = { id: string; startTime: number; duration: number; content?: string };
export type AuthoredClip = {
  id: string;
  type: string;
  name: string;
  startTime: number;
  duration: number;
  zIndex: number;
  content?: string;
};

export function readTimeline(project: OpenProject) {
  return apiRequest<{ elements: AuthoredClip[]; duration: number }>(
    `/projects/${project.projectId}/timeline/${project.revision}`,
  );
}

export function updateTimeline(project: OpenProject, change: TimelineChange) {
  return apiRequest<OpenProject>(`/projects/${project.projectId}/timeline`, "PUT", {
    ...change,
    revision: project.revision,
  });
}
