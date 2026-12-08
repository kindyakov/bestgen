export const chatFileTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
] as const;
export const chatFileLimit = 5;
export const chatFileSize = 10 * 1024 * 1024;
export const chatUploadSize = 20 * 1024 * 1024;

export function chatFileKind(type: string) {
  if (type.startsWith("image/")) return "image";
  return type === "application/pdf" ? "pdf" : "text";
}

export function chatFileProblem(file: File) {
  if (!chatFileTypes.some((type) => type === file.type))
    return "Выберите изображение, PDF или текстовый файл.";
  if (file.size === 0 || file.size > chatFileSize)
    return "Размер вложения должен быть от 1 байта до 10 МБ.";
}
