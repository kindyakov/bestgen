import { useSignalValue } from "@a2ui/react";
import { DataModel } from "@a2ui/web_core";
import { assetPath } from "@bestgen/interactive-chat/catalog";
import type { InteractiveAsset } from "@bestgen/interactive-chat/message";
import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";

const emptyModel = new DataModel({});

export function useStyleMaterials(
  chatPath: string | undefined,
  model: DataModel | undefined,
  readOnly: boolean,
  local?: (InteractiveAsset & { url: string })[],
) {
  const asset = useSignalValue((model ?? emptyModel).getSignal<string>(assetPath));
  const [assets, setAssets] = useState<InteractiveAsset[]>();
  const [issue, setIssue] = useState("");
  const [selection, setSelection] = useState<{ value: string; url: string }>();
  const [failedAsset, setFailedAsset] = useState("");
  const [libraryFolder, setLibraryFolder] = useState<string>();
  useEffect(() => {
    if (!chatPath || readOnly) return;
    const request = new AbortController();
    const libraryFolder = localStorage.getItem("bestgen.library") || undefined;
    setLibraryFolder(libraryFolder);
    apiRequest<{ assets: InteractiveAsset[]; libraryUnavailable?: boolean }>(
      `${chatPath}/interactive-materials`,
      "POST",
      { libraryFolder },
      request.signal,
    ).then(
      (result) => {
        setAssets(result.assets);
        setIssue(result.libraryUnavailable ? "Библиотека недоступна." : "");
      },
      () => {
        if (request.signal.aborted) return;
        setAssets([]);
        setIssue("Не удалось загрузить список материалов.");
      },
    );
    return () => request.abort();
  }, [chatPath, readOnly]);

  useEffect(() => {
    if (!chatPath || !asset || readOnly) return;
    const request = new AbortController();
    let url: string | undefined;
    void fetch(`/api/bestgen${chatPath}/interactive-materials`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ libraryFolder, asset }),
      signal: request.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Материал недоступен.");
        const file = await response.blob();
        if (request.signal.aborted) return;
        url = URL.createObjectURL(file);
        setSelection({ value: asset, url });
        setFailedAsset("");
      })
      .catch(() => {
        if (!request.signal.aborted) setFailedAsset(asset);
      });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset, chatPath, libraryFolder, readOnly]);
  return {
    assets: local ?? assets ?? (chatPath ? undefined : []),
    libraryFolder,
    assetIssue: asset && failedAsset === asset ? "Материал недоступен. Выберите другой." : issue,
    selectedAssetImage: readOnly
      ? undefined
      : (local?.find(({ value }) => value === asset)?.url ??
        (asset && selection?.value === asset ? selection.url : undefined)),
  };
}
