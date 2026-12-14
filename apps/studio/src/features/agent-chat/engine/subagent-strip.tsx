"use client";

import type { ChatSubagent } from "@bestgen/workerdeck/chat";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronDown, Workflow } from "lucide-react";

const statuses = {
  running: { label: "В работе", color: "text-focus" },
  done: { label: "Завершено", color: "text-subtle" },
  failed: { label: "Ошибка", color: "text-danger" },
  unknown: { label: "Итог неизвестен", color: "text-subtle" },
};

export function SubagentStrip({ subagents }: { subagents?: ChatSubagent[] }) {
  if (!subagents?.length) return null;
  return (
    <section aria-label="Субагенты Codex" className="rounded-lg border border-edge bg-raised p-2.5">
      <h3 className="flex items-center gap-2 text-xs font-semibold">
        <Workflow aria-hidden="true" className="size-3.5 text-focus" /> Субагенты
      </h3>
      <ul className="mt-1 grid max-h-36 gap-1 overflow-auto p-0.5">
        {subagents.map(({ id, turn, name, task, status, result }) => {
          const label = name || task || "Субагент Codex";
          const summary = (
            <>
              <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
              <span className={`shrink-0 ${statuses[status].color}`}>{statuses[status].label}</span>
            </>
          );
          return (
            <li key={`${turn}:${id}`} className="rounded-md border border-edge bg-panel text-xs">
              {task || result ? (
                <Collapsible>
                  <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus">
                    {summary}
                    <ChevronDown
                      aria-hidden="true"
                      className="size-3 shrink-0 group-data-open:rotate-180"
                    />
                  </CollapsibleTrigger>
                  <CollapsiblePanel className="space-y-1 px-2 pb-2 wrap-anywhere">
                    {task && <p className="whitespace-pre-wrap">{task}</p>}
                    {result && <p className="whitespace-pre-wrap text-subtle">{result}</p>}
                  </CollapsiblePanel>
                </Collapsible>
              ) : (
                <div className="flex items-center gap-2 px-2 py-1.5">{summary}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
