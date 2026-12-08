import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { FileUp } from "lucide-react";
import { ActionButton } from "./action-button";

export function FileDropField({
  label,
  file,
  accept,
  disabled,
  onChange,
  onReject,
}: {
  label: string;
  file?: File;
  accept?: string;
  disabled?: boolean;
  onChange: (file?: File) => void;
  onReject?: () => void;
}) {
  return (
    <FileInput
      value={file ? [file] : []}
      accept={accept}
      disabled={disabled}
      onValueChange={(files) => onChange(files[0])}
      onReject={onReject}
    >
      <FileInputDropzone className="flex min-h-20 flex-wrap items-center gap-3 rounded-lg border border-dashed border-edge bg-canvas px-3 py-2 text-sm data-drag-accept:border-focus data-drag-accept:bg-control-hover data-drag-reject:border-danger">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-raised text-subtle">
          <FileUp aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-24 flex-1">
          <p className="truncate font-medium" title={file?.name}>
            {file?.name ?? label}
          </p>
          <p className="text-xs text-subtle">{file ? "Файл выбран" : "Перетащите файл сюда"}</p>
        </div>
        <FileInputTrigger render={<ActionButton />} aria-label={`Выбрать файл · ${label}`}>
          {file ? "Заменить файл" : "Выбрать файл"}
        </FileInputTrigger>
      </FileInputDropzone>
    </FileInput>
  );
}
