import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselViewport,
} from "@ui-sdk/react/carousel";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Clapperboard,
  Copy,
  Folder,
  Ellipsis,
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
  type ProjectTemplateSelection,
  requestProject,
  requestProjectVariants,
} from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { ProjectTemplateGallery } from "./project-template-gallery";
import { projectFormats } from "./project-picker";

const menuItem =
  "flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm data-highlighted:bg-control-hover";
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
  onOpen: (folder: string) => Promise<void>;
  onCreate: (id: string, input: CreateVariant) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const projectName = project.variant?.projectName ?? project.name;
  const projectFolder = project.variant?.projectFolder ?? project.folder;
  const variantName = project.variant?.name ?? "Основной";
  const isMain = project.folder === projectFolder;
  const [opening, setOpening] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<{ id: string; variants?: ProjectVariant[]; problem?: string }>();
  const [draft, setDraft] = useState<VariantAction>();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<ProjectTemplateSelection>();
  const [format, setFormat] = useState<ProjectFormat>("9:16");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const add = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<Pick<ProjectVariant, "name" | "folder">>();
  const selected = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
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
  }, [refresh, project.projectId, variantName]);

  const currentList = list?.id === project.projectId ? list : undefined;
  useEffect(() => {
    if (!viewport.current) return;
    let frame: number;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        selected.current?.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
    });
    observer.observe(viewport.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [project.folder, currentList?.variants]);
  const variants = currentList?.variants ?? [
    { folder: projectFolder, name: isMain ? variantName : "Основной" },
    ...(!isMain ? [{ folder: project.folder, name: variantName }] : []),
  ];

  async function switchVariant(folder: string) {
    if (busy || opening || folder === project.folder) return;
    setOpening(folder);
    try {
      await onOpen(folder);
    } finally {
      setOpening(undefined);
    }
  }

  function start(mode: VariantAction, variant?: Pick<ProjectVariant, "name" | "folder">) {
    setTarget(variant);
    const source = variant?.name ?? variantName;
    setName(
      mode === "rename" ? source : mode === "duplicate" ? `${source.slice(0, 62)} — копия` : "",
    );
    setFormat("9:16");
    setTemplate(undefined);
    setProblem("");
    setDraft(mode);
  }

  async function submit() {
    if (!draft || saving || (draft !== "delete" && !name.trim())) return;
    setSaving(true);
    setProblem("");
    try {
      const id =
        target && target.folder !== project.folder
          ? (await requestProject(target.folder)).projectId
          : project.projectId;
      if (draft === "delete") await onDelete(id);
      else if (draft === "rename") await onRename(id, name.trim());
      else
        await onCreate(id, {
          name: name.trim(),
          mode: draft,
          ...(draft === "new" && {
            format,
            template: template?.template.id,
            templateConfig: template?.config,
          }),
        });
      setRefresh((value) => value + 1);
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
    <div className="order-last flex min-w-0 flex-[1_1_100%] flex-col gap-3 md:flex-row md:items-center lg:order-none lg:flex-[1_1_15rem] lg:gap-5 lg:border-l lg:border-edge lg:ps-5">
      <div className="grid min-w-0 content-center md:w-[clamp(10rem,16vw,17rem)] md:shrink-0">
        <span className="flex items-center gap-1.5 text-[0.6875rem] font-medium leading-3 text-subtle">
          <Folder aria-hidden="true" className="size-3" />
          Проект
        </span>
        <h1 className="mt-0.5 truncate text-sm font-semibold leading-5" title={projectName}>
          {projectName}
        </h1>
        <span
          className="truncate text-left text-[0.6875rem] leading-[0.875rem] text-subtle [direction:rtl]"
          title={projectFolder}
        >
          <span className="sr-only">Расположение: </span>
          <bdi dir="ltr">{projectFolder}</bdi>
        </span>
      </div>

      <div className="min-w-0 max-w-[58rem] flex-1 md:border-l md:border-edge md:ps-4 lg:ps-5">
        <div className="mb-1 flex items-center gap-1.5 text-[0.6875rem] font-medium leading-3 text-subtle">
          <Clapperboard aria-hidden="true" className="size-3" />
          Варианты ролика
          <span role="status" className="text-focus">
            {opening && "Открываем…"}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Carousel
            aria-label="Варианты проекта"
            dragFree
            slidesPerPage="auto"
            className="flex w-auto min-w-0 max-w-full items-center gap-1 [&:has(>button:first-child[data-disabled]):has(>button:last-child[data-disabled])>button]:hidden"
          >
            <CarouselPrevious
              aria-label="Прокрутить варианты влево"
              className="grid size-7 shrink-0 place-items-center rounded-lg hover:bg-control-hover data-disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </CarouselPrevious>
            <CarouselViewport
              ref={viewport}
              className="min-w-0 cursor-grab select-none [scrollbar-width:none] data-dragging:cursor-grabbing"
            >
              <CarouselContent className="gap-1.5">
                {variants.map((variant) => {
                  const active = variant.folder === project.folder;
                  const loading = opening === variant.folder;
                  return (
                    <CarouselItem
                      key={variant.folder}
                      className="max-w-full basis-full sm:basis-auto"
                    >
                      <div
                        className={`group/variant flex h-8 items-center rounded-md border pe-1 text-xs font-medium sm:max-w-56 ${active ? "border-focus/45 bg-action/15 font-semibold text-ink" : "border-edge bg-raised text-ink hover:border-subtle/60 hover:bg-control-hover"}`}
                      >
                        <button
                          type="button"
                          ref={active ? selected : undefined}
                          disabled={busy}
                          aria-pressed={active}
                          aria-busy={loading}
                          title={variant.name}
                          onClick={() => void switchVariant(variant.folder)}
                          className="flex h-full min-w-0 grow cursor-pointer items-center gap-1.5 rounded-md ps-3 pe-1 focus-visible:outline-focus"
                        >
                          {active && (
                            <Check
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-focus"
                              strokeWidth={2.5}
                            />
                          )}
                          <span className="truncate">{variant.name}</span>
                        </button>
                        {loading ? (
                          <span className="grid size-6 shrink-0 place-items-center text-focus">
                            <LoaderCircle
                              aria-hidden="true"
                              className="size-4 motion-safe:animate-spin"
                            />
                          </span>
                        ) : (
                          <Menu
                            onAction={(action) => {
                              if (
                                action === "duplicate" ||
                                action === "rename" ||
                                action === "delete"
                              )
                                start(action, variant);
                            }}
                          >
                            <MenuTrigger
                              disabled={busy}
                              aria-label={`Действия с вариантом ${variant.name}`}
                              title="Действия с вариантом"
                              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-subtle transition-none hover:bg-transparent hover:text-ink focus-visible:opacity-100 focus-visible:outline-focus aria-expanded:text-ink aria-expanded:opacity-100 group-hover/variant:opacity-100 [@media(hover:hover)]:opacity-0"
                            >
                              <Ellipsis aria-hidden="true" className="size-4" />
                            </MenuTrigger>
                            <MenuContent
                              align="end"
                              sideOffset={8}
                              className="z-50 w-56 rounded-xl border border-edge bg-panel p-1.5 text-ink shadow-xl"
                            >
                              <div className="flex items-center gap-2 px-2.5 py-2 text-xs text-subtle">
                                <span className="truncate">{variant.name}</span>
                                {"format" in variant && variant.format && (
                                  <span className="ms-auto font-mono">{variant.format}</span>
                                )}
                              </div>
                              <MenuItem value="duplicate" className={menuItem}>
                                <Copy aria-hidden="true" className="size-4" />
                                Дублировать
                              </MenuItem>
                              <MenuItem value="rename" className={menuItem}>
                                <Pencil aria-hidden="true" className="size-4" />
                                Переименовать
                              </MenuItem>
                              {variant.folder !== projectFolder && (
                                <MenuItem value="delete" className={`${menuItem} text-danger`}>
                                  <Trash2 aria-hidden="true" className="size-4" />
                                  Удалить
                                </MenuItem>
                              )}
                            </MenuContent>
                          </Menu>
                        )}
                      </div>
                    </CarouselItem>
                  );
                })}
              </CarouselContent>
            </CarouselViewport>
            <CarouselNext
              aria-label="Прокрутить варианты вправо"
              className="grid size-7 shrink-0 place-items-center rounded-lg hover:bg-control-hover data-disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </CarouselNext>
          </Carousel>
          <ActionButton
            ref={add}
            disabled={busy}
            aria-label="Создать вариант"
            title="Создать вариант"
            className="h-8 min-h-8! shrink-0 gap-1.5 border-dashed border-subtle/60 bg-transparent px-2.5 text-xs font-medium"
            onClick={() => start("new")}
          >
            <Plus aria-hidden="true" className="size-4" />
            <span className="hidden sm:inline">Новый вариант</span>
          </ActionButton>
          {currentList?.problem && (
            <button
              type="button"
              className="text-xs text-danger"
              title={currentList.problem}
              onClick={() => setRefresh((value) => value + 1)}
            >
              Повторить
            </button>
          )}
        </div>
      </div>

      <Dialog
        open={draft !== undefined && draft !== "delete"}
        onOpenChange={(open) => {
          if (!open && !saving) setDraft(undefined);
        }}
      >
        <DialogContent
          data-studio-overlay
          initialFocus={() => nameInput.current}
          finalFocus={() => (target ? selected.current : add.current)}
          className="fixed inset-0 z-40 m-auto h-fit max-h-[85svh] w-[min(26rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-edge bg-panel p-5 text-ink shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-semibold">
              {draft === "rename"
                ? "Переименовать вариант"
                : draft === "duplicate"
                  ? "Дублировать вариант"
                  : "Новый вариант"}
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
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">Формат кадра</span>
                  <StudioSelect
                    label="Формат кадра нового ролика"
                    value={format}
                    onChange={setFormat}
                    options={projectFormats}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">Шаблон</span>
                  <ProjectTemplateGallery
                    disabled={saving}
                    format={format}
                    selected={template}
                    onSelect={setTemplate}
                  />
                </div>
              </>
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
          finalFocus={() => (target ? selected.current : add.current)}
          className="fixed inset-0 z-40 m-auto h-fit max-h-[85svh] w-[min(26rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-edge bg-panel p-5 text-ink shadow-2xl"
        >
          <AlertDialogTitle className="mb-2 text-lg font-semibold">
            Удалить вариант «{target?.name}»?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-subtle">
            Файлы варианта будут перемещены в архив проекта.
            {target?.folder === project.folder && " Затем откроется основной ролик."}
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
