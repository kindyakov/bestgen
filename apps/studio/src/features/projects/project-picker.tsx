import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { ArrowRight, Clock3, Folder, FolderOpen, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";

export function ProjectPicker({
  folders,
  pending,
  onOpen,
  onChoose,
}: {
  folders: string[];
  pending: boolean;
  onOpen: (folder: string) => void;
  onChoose: () => void;
}) {
  const [path, setPath] = useState("");
  const [manual, setManual] = useState(false);

  return (
    <section aria-labelledby="open-title" className="rounded-2xl bg-panel p-6 shadow-sm sm:p-8">
      <div className="flex items-start gap-4">
        <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-control-hover text-ink">
          <FolderOpen aria-hidden="true" className="size-6" />
        </div>
        <div>
          <h2 id="open-title" className="text-2xl font-semibold tracking-tight">
            Открыть проект
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-6 text-subtle">
            Выберите папку с композицией HyperFrames или пустую папку для нового проекта.
          </p>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <ActionButton
          intent="primary"
          disabled={pending}
          onClick={onChoose}
          className="min-h-10 px-4"
        >
          <FolderOpen aria-hidden="true" className="size-4" />
          Выбрать папку
        </ActionButton>
        <ActionButton
          intent="quiet"
          disabled={pending}
          aria-expanded={manual}
          aria-controls="manual-project-path"
          onClick={() => setManual(!manual)}
        >
          <SquareTerminal aria-hidden="true" className="size-4" />
          Ввести путь вручную
        </ActionButton>
      </div>
      <div id="manual-project-path" hidden={!manual}>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (path.trim()) onOpen(path.trim());
          }}
        >
          <Field name="folder" className="min-w-48 flex-1">
            <FieldLabel className="mb-1.5 block text-sm font-medium">Путь к папке</FieldLabel>
            <Input
              value={path}
              onValueChange={setPath}
              placeholder={"C:\\Видео\\Мой проект"}
              required
              className="min-h-9 w-full rounded-lg border border-edge bg-panel px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
          </Field>
          <ActionButton type="submit" disabled={pending || !path.trim()}>
            Открыть
            <ArrowRight aria-hidden="true" className="size-4" />
          </ActionButton>
        </form>
      </div>
      {folders.length > 0 && (
        <div className="mt-7 border-t border-edge pt-4">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Clock3 aria-hidden="true" className="size-4 text-subtle" />
            Недавние проекты
          </h3>
          <ul className="mt-2 space-y-1">
            {folders.map((folder) => (
              <li key={folder}>
                <ActionButton
                  intent="quiet"
                  disabled={pending}
                  onClick={() => onOpen(folder)}
                  className="h-auto w-full justify-start gap-3 px-2 py-2 text-left"
                >
                  <Folder aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{folder.split(/[\\/]/).at(-1) || folder}</span>
                    <span className="block truncate text-xs text-subtle">{folder}</span>
                  </span>
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                </ActionButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
