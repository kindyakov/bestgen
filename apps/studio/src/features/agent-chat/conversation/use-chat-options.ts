import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import type { Chat } from "../connection/chat-poll";

type ChatOptions =
  paths["/projects/{id}/chat/{engine}/options"]["get"]["responses"][200]["content"]["application/json"];
const noOptions: ChatOptions = { models: [], accepts: [], reasoningEfforts: [], skills: [] };
export function useChatOptions(path: string, data: Chat | undefined, offline: boolean) {
  const running = data?.running ?? false;
  const latestSettledMessageId = running ? undefined : data?.messages.at(-1)?.id;
  const [loadedOptions, setLoadedOptions] = useState<{ path: string; value: ChatOptions }>();
  const options = loadedOptions?.path === path ? loadedOptions.value : noOptions;
  const optionsRequest = useRef<AbortController | null>(null);
  const [contextVersion, setContextVersion] = useState(0);
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<string | null>();
  const selectedModel = model ?? options.model;
  const effortsFor = (value?: string) =>
    options.models.find((item) => item.value === value)?.reasoningEfforts ??
    options.reasoningEfforts;
  const efforts = effortsFor(selectedModel);
  const selectedEffort = effort === undefined ? options.reasoningEffort : effort;
  useEffect(() => {
    if (!data?.available || offline) return;
    const request = new AbortController();
    optionsRequest.current = request;
    void apiRequest<ChatOptions>(`${path}/options`, "GET", undefined, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setLoadedOptions({ path, value });
      })
      .catch(() => undefined);
    return () => request.abort();
  }, [path, data?.available, offline, running, latestSettledMessageId, contextVersion]);

  function selectModel(value: string) {
    setModel(value);
    if (!selectedEffort || !effortsFor(value).includes(selectedEffort)) setEffort(null);
  }

  function contextCleared(chat: Chat) {
    optionsRequest.current?.abort();
    setLoadedOptions({
      path,
      value: { ...options, compactContext: false, contextUsage: chat.contextUsage },
    });
    setContextVersion((version) => version + 1);
  }

  return {
    ...options,
    skills: options.skills ?? noOptions.skills,
    modelOverride: model,
    effortOverride: effort,
    selectedModel,
    efforts,
    selectedEffort: selectedEffort && efforts.includes(selectedEffort) ? selectedEffort : undefined,
    selectModel,
    selectEffort: setEffort,
    contextCleared,
  };
}
