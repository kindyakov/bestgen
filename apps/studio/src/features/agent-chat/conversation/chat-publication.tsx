import { Input } from "@ui-sdk/react/input";
import { useState } from "react";
import { apiRequest } from "@/shared/api/request";
import { StudioSelect } from "@/shared/ui/studio-select";

const materialKinds = [
  { value: "style", label: "Стиль" },
  { value: "image", label: "Изображение" },
  { value: "audio", label: "Аудио" },
  { value: "settings", label: "Настройки" },
] as const;

type MaterialKind = (typeof materialKinds)[number]["value"];
const fieldClass =
  "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-focus";

export function useChatPublication(onError: (message: string) => void) {
  const [publish, setPublish] = useState(false);
  const [material, setMaterial] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [library, setLibrary] = useState("");
  const [materialKind, setMaterialKind] = useState<MaterialKind>("style");
  const [replaceId, setReplaceId] = useState("");
  const [libraryOptions, setLibraryOptions] = useState<
    Array<{ id: string; name: string; assets: Array<{ id: string; filename: string }> }>
  >([]);

  async function togglePublish() {
    setPublish(!publish);
    if (publish) return;
    const folder = localStorage.getItem("bestgen.library");
    if (!folder) return;
    setLibrary(folder);
    try {
      const value = await apiRequest<{ collections: typeof libraryOptions }>(
        "/library/open",
        "POST",
        { folder },
      );
      setLibraryOptions(value.collections);
      setCollectionId(value.collections[0]?.id ?? "");
    } catch (problem) {
      onError(problem instanceof Error ? problem.message : "Сбой загрузки коллекций.");
    }
  }

  function parameters() {
    if (!library || !collectionId || !material.trim()) {
      throw new Error("Выберите коллекцию и укажите файл для публикации.");
    }
    return {
      folder: library,
      collectionId,
      file: material.trim(),
      kind: materialKind,
      ...(replaceId && { replaceId }),
    };
  }

  return {
    enabled: publish,
    toggle: togglePublish,
    parameters,
    fields: {
      library,
      collectionId,
      setCollectionId,
      material,
      setMaterial,
      materialKind,
      setMaterialKind,
      replaceId,
      setReplaceId,
      libraryOptions,
    },
  };
}

export function ChatPublicationFields({
  fields: {
    library,
    collectionId,
    setCollectionId,
    material,
    setMaterial,
    materialKind,
    setMaterialKind,
    replaceId,
    setReplaceId,
    libraryOptions,
  },
}: {
  fields: ReturnType<typeof useChatPublication>["fields"];
}) {
  return (
    <div className="grid gap-2 rounded-md border border-edge bg-raised p-2 sm:grid-cols-2">
      {!library && (
        <p className="sm:col-span-2 text-sm text-subtle">
          Сначала откройте папку в панели «Библиотека».
        </p>
      )}
      <StudioSelect
        label="Коллекция"
        value={collectionId}
        onChange={(value) => {
          setCollectionId(value);
          setReplaceId("");
        }}
        options={[
          { value: "", label: "Выберите коллекцию" },
          ...libraryOptions.map((option) => ({ value: option.id, label: option.name })),
        ]}
      />
      <Input
        aria-label="Файл проекта"
        placeholder="design.md"
        value={material}
        onValueChange={setMaterial}
        className={fieldClass}
      />
      <StudioSelect
        label="Тип материала"
        value={materialKind}
        onChange={setMaterialKind}
        options={materialKinds}
      />
      <StudioSelect
        label="Действие с материалом"
        value={replaceId}
        onChange={setReplaceId}
        options={[
          { value: "", label: "Добавить материал" },
          ...(libraryOptions.find((entry) => entry.id === collectionId)?.assets ?? []).map(
            (asset) => ({ value: asset.id, label: `Обновить ${asset.filename}` }),
          ),
        ]}
      />
    </div>
  );
}
