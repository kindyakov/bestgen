import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import {
  Check,
  ChevronDown,
  Copy,
  Folder,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type CreateVariant,
  type OpenProject,
  type ProjectFormat,
  type ProjectVariant,
  requestProjectVariants,
} from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { projectFormats } from "./project-picker";

const menuItem =
  "flex min-h-9 w-full cursor-default items-center gap-2 rounded-md px-2.5 text-sm data-highlighted:bg-control-hover";
type VariantAction = CreateVariant["mode"] | "rename" | "delete";

export function ProjectHeader({
  project,
  busy,
  onOpen,
  onCreate,
  onRename,
  onDelete,
}: {
  project: OpenProject;
  busy: boolean;
  onOpen: (folder: string) => void;
  onCreate: (input: CreateVariant) => Promise<void>;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const projectName = project.variant?.projectName ?? project.name;
  const projectFolder = project.variant?.projectFolder ?? project.folder;
  const variantName = project.variant?.name ?? "Основной";
  const isMain = project.folder === projectFolder;
  const [menuOpen, setMenuOpen] = useState(false);
  const [list, setList] = useState<{ id: string; variants?: ProjectVariant[]; problem?: string }>();
  const [draft, setDraft] = useState<VariantAction>();
  const [name, setName] = useState("");
  const [format, setFormat] = useState<ProjectFormat>("9:16");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const request = new AbortController();
    const id = project.projectId;
    void requestProjectVariants(id, request.signal).then(
      (variants) => {
        if (!request.signal.aborted) setList({ id, variants });
      },
      (error: unknown) => {
        if (!request.signal.aborted)
          setList({
            id,
            problem: error instanceof Error ? error.message : "Не удалось загрузить варианты.",
          });
      },
    );
    return () => request.abort();
  }, [menuOpen, project.projectId]);

  const currentList = list?.id === project.projectId ? list : undefined;
  const variants = currentList?.variants ?? [
    { folder: projectFolder, name: isMain ? variantName : "Основной" },
    ...(!isMain ? [{ folder: project.folder, name: variantName }] : []),
  ];

  function start(mode: VariantAction) {
    setName(
      mode === "rename"
        ? variantName
        : mode === "duplicate"
          ? `${variantName.slice(0, 62)} — копия`
          : "",
    );
    setFormat("9:16");
    setProblem("");
    setDraft(mode);
  }

  async function submit() {
    if (!draft || saving || (draft !== "delete" && !name.trim())) return;
    setSaving(true);
    setProblem("");
    try {
      if (draft === "delete") await onDelete();
      else if (draft === "rename") await onRename(name.trim());
      else await onCreate({ name: name.trim(), mode: draft, ...(draft === "new" && { format }) });
      setList(undefined);
      setDraft(undefined);
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : "Не удалось выполнить действие с вариантом.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="order-last flex min-w-0 flex-[1_1_100%] items-center gap-3 sm:order-none sm:flex-[1_1_15rem] sm:border-l sm:border-edge sm:ps-3 lg:gap-4">
      <div className="grid min-w-0 content-center gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-[0.6875rem] font-medium text-subtle">Проект</span>
          <h1 className="truncate text-sm font-semibold" title={projectName}>
            {projectName}
          </h1>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] text-subtle">
          <Folder aria-hidden="true" className="hidden size-3 shrink-0 lg:block" />
          <span className="shrink-0 font-medium">Расположение</span>
          <span className="truncate font-mono" title={projectFolder}>
            {projectFolder}
          </span>
        </div>
      </div>

      <Menu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onAction={(action) => {
          if (
            action === "new" ||
            action === "duplicate" ||
            action === "rename" ||
            action === "delete"
          )
            start(action);
        }}
      >
        <MenuTrigger
          render={
            <ActionButton
              ref={trigger}
              intent="quiet"
              disabled={busy}
              aria-label={`Выбрать вариант, текущий ${variantName}`}
              className="group ms-auto flex min-h-10 max-w-48 shrink-0 gap-2 rounded-lg border border-edge bg-raised/60 px-2.5 text-start sm:ms-0"
            />
          }
        >
          <Layers aria-hidden="true" className="size-4 shrink-0 text-focus" />
          <span className="grid min-w-0 leading-tight">
            <span className="text-[0.625rem] font-medium text-subtle">Вариант</span>
            <span className="max-w-[25vw] truncate text-xs font-semibold sm:max-w-28 lg:max-w-36">
              {variantName}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-3.5 shrink-0 text-subtle transition-transform group-aria-expanded:rotate-180"
          />
        </MenuTrigger>
        <MenuContent
          align="start"
          sideOffset={7}
          className="z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-edge bg-panel p-1.5 text-ink shadow-xl"
        >
          <div className="px-2.5 pt-1.5 pb-1 text-[0.6875rem] font-medium text-subtle">
            Варианты проекта
          </div>
          <MenuRadioGroup
            value={project.folder}
            onValueChange={(folder) => {
              if (typeof folder === "string" && folder !== project.folder) onOpen(folder);
            }}
            className="max-h-60 overflow-auto"
          >
            {variants.map((variant) => (
              <MenuRadioItem
                key={variant.folder}
                value={variant.folder}
                label={variant.name}
                aria-label={variant.name}
                closeOnSelect
                className={menuItem}
              >
                <span className="min-w-0 flex-1 truncate" title={variant.name}>
                  {variant.name}
                </span>
                {"format" in variant && variant.format && (
                  <span className="shrink-0 text-xs text-subtle">{variant.format}</span>
                )}
                {variant.folder === project.folder && (
                  <Check aria-hidden="true" className="size-4 shrink-0 text-focus" />
                )}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {(!currentList || currentList.problem) && (
            <p role="status" className="px-2.5 py-1 text-xs text-subtle">
              {currentList?.problem ?? "Загружаем варианты…"}
            </p>
          )}
          <MenuSeparator className="my-1 border-t border-edge" />
          <MenuItem value="new" className={menuItem}>
            <Plus aria-hidden="true" className="size-4 text-focus" /> Новый ролик
          </MenuItem>
          <MenuItem value="duplicate" className={menuItem}>
            <Copy aria-hidden="true" className="size-4 text-subtle" /> Дублировать текущий
          </MenuItem>
          <MenuSeparator className="my-1 border-t border-edge" />
          <MenuItem value="rename" className={menuItem}>
            <Pencil aria-hidden="true" className="size-4 text-subtle" /> Переименовать текущий
          </MenuItem>
          {!isMain && (
            <MenuItem value="delete" className={`${menuItem} text-danger`}>
              <Trash2 aria-hidden="true" className="size-4" /> Удалить текущий
            </MenuItem>
          )}
        </MenuContent>
      </Menu>

      <Dialog
        open={draft !== undefined && draft !== "delete"}
        onOpenChange={(open) => {
          if (!open && !saving) setDraft(undefined);
        }}
      >
        <DialogContent
          data-studio-overlay
          initialFocus={() => nameInput.current}
          finalFocus={() => trigger.current}
          className="fixed inset-0 z-40 m-auto h-fit max-h-[85svh] w-[min(26rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-edge bg-panel p-5 text-ink shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-semibold">
              {draft === "rename"
                ? "Переименовать вариант"
                : draft === "duplicate"
                  ? "Дублировать текущий ролик"
                  : "Новый ролик"}
            </DialogTitle>
            <DialogClose
              aria-label="Закрыть окно варианта"
              disabled={saving}
              render={<ActionButton intent="quiet" className="size-8 px-0" />}
            >
              <X aria-hidden="true" className="size-4" />
            </DialogClose>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="grid gap-4"
          >
            <Field name="name">
              <FieldLabel className="mb-1.5 block text-sm font-medium">
                Название варианта
              </FieldLabel>
              <Input
                ref={nameInput}
                value={name}
                onValueChange={setName}
                placeholder="Например, короткая версия"
                maxLength={72}
                required
                disabled={saving}
                className="min-h-10 w-full rounded-md border border-edge bg-canvas px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-focus"
              />
            </Field>
            {draft === "new" && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Формат кадра</span>
                <StudioSelect
                  label="Формат кадра нового ролика"
                  value={format}
                  onChange={setFormat}
                  options={projectFormats}
                />
              </div>
            )}
            {problem && (
              <p role="alert" className="text-sm text-danger">
                {problem}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-edge pt-4">
              <DialogClose disabled={saving} render={<ActionButton intent="quiet" />}>
                Отмена
              </DialogClose>
              <ActionButton type="submit" intent="primary" disabled={saving || !name.trim()}>
                {saving && (
                  <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                )}
                {draft === "rename"
                  ? "Сохранить название"
                  : draft === "duplicate"
                    ? "Создать копию"
                    : "Создать ролик"}
              </ActionButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={draft === "delete"}
        onOpenChange={(open, details) => {
          if (!open && saving) details.cancel();
          else if (!open) setDraft(undefined);
        }}
      >
        <AlertDialogContent
          data-studio-overlay
          finalFocus={() => trigger.current}
          className="fixed inset-0 z-40 m-auto h-fit max-h-[85svh] w-[min(26rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-edge bg-panel p-5 text-ink shadow-2xl"
        >
          <AlertDialogTitle className="mb-2 text-lg font-semibold">
            Удалить вариант «{variantName}»?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-subtle">
            Файлы варианта будут перемещены в архив проекта. Затем откроется основной ролик.
          </AlertDialogDescription>
          {problem && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {problem}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2 border-t border-edge pt-4">
            <AlertDialogClose disabled={saving} render={<ActionButton intent="quiet" />}>
              Отмена
            </AlertDialogClose>
            <ActionButton
              intent="secondary"
              disabled={saving}
              onClick={() => void submit()}
              className="border-danger/40 text-danger enabled:hover:bg-danger/10"
            >
              {saving && (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              )}
              Удалить вариант
            </ActionButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
