import { commandTrigger, mentionTrigger, type TriggerSuggestion } from "@workerdeck/ui";
import { useMemo } from "react";

export type ChatShortcut = { name: string; description?: string };

export function useComposerTriggers(
  commands: readonly ChatShortcut[],
  projectFiles: readonly string[],
  skills: readonly ChatShortcut[],
) {
  return useMemo(() => {
    function search(query: string, suggestions: TriggerSuggestion[]) {
      const term = query.toLowerCase();
      const matches = suggestions.filter(
        ({ value, description }) =>
          value.toLowerCase().includes(term) || description?.toLowerCase().includes(term),
      );
      return matches
        .sort(
          (left, right) =>
            Number(right.value.toLowerCase().startsWith(term)) -
            Number(left.value.toLowerCase().startsWith(term)),
        )
        .slice(0, 12);
    }
    return [
      commandTrigger({
        position: "start",
        accessibilityLabel: "Команды чата",
        emptyMessage: "Команды не найдены",
        onSearch: (query) =>
          search(
            query,
            commands.map(({ name, description }) => ({
              value: name,
              label: `/${name}`,
              description,
            })),
          ),
        insertAsText: ({ value }) => `/${value} `,
      }),
      mentionTrigger({
        accessibilityLabel: "Файлы проекта",
        emptyMessage: "Файлы не найдены",
        onSearch: (query) =>
          search(
            query,
            projectFiles.map((file) => ({ value: file, label: file })),
          ),
        insertAsText: ({ value }) => `@${/[\s"\\]/.test(value) ? JSON.stringify(value) : value} `,
      }),
      mentionTrigger({
        char: "$",
        accessibilityLabel: "Навыки агента",
        emptyMessage: "Навыки не найдены",
        onSearch: (query) =>
          search(
            query,
            skills.map(({ name, description }) => ({
              value: name,
              label: `$${name}`,
              description,
            })),
          ),
        insertAsText: ({ value }) => `$${value} `,
      }),
    ];
  }, [commands, projectFiles, skills]);
}
