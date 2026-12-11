import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { useEffect, useState } from "react";
import { readMotionCatalog, type MotionEffect, type PresetId } from "@/shared/api/motion";
import type { ProjectTemplate, ProjectTemplateConfig } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { StudioSelect } from "@/shared/ui/studio-select";

type Logo = NonNullable<ProjectTemplateConfig["logo"]>;
type Library = paths["/library/open"]["post"]["responses"][200]["content"]["application/json"];
const fieldClass =
  "w-full min-w-0 rounded-md border border-edge bg-canvas px-2.5 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-focus";

export function ProjectTemplateFields({
  template,
  config,
  scene,
  onScene,
  onChange,
}: {
  template: ProjectTemplate;
  config: ProjectTemplateConfig;
  scene: string;
  onScene: (scene: string) => void;
  onChange: (config: ProjectTemplateConfig) => void;
}) {
  const scenes = [
    ...new Set(template.fields.flatMap((field) => (field.scene ? [field.scene] : []))),
  ];
  const [presets, setPresets] = useState<MotionEffect[]>();
  const [motionError, setMotionError] = useState(false);
  useEffect(() => {
    let active = true;
    void readMotionCatalog().then(
      (effects) => {
        if (active) setPresets(effects.filter(({ kind }) => kind === "preset"));
      },
      () => {
        if (active) setMotionError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="grid gap-3">
      {scenes.length > 1 && (
        <StudioSelect
          label="Сцена шаблона"
          value={scene}
          onChange={onScene}
          options={scenes.map((item) => ({ value: String(item), label: `Сцена ${item}` }))}
          className="w-full"
        />
      )}
      {template.fields
        .filter((field) => !field.scene || String(field.scene) === scene)
        .map((field) => {
          const change = (value: string) => {
            const values = { ...config.values };
            if (value === field.defaultValue) delete values[field.id];
            else values[field.id] = value;
            onChange({ ...config, values: Object.keys(values).length ? values : undefined });
          };
          const props = {
            name: field.id,
            value: config.values?.[field.id] ?? field.defaultValue,
            onValueChange: change,
            maxLength: field.maxLength,
            className: fieldClass,
          };
          return (
            <Field key={field.id} className="grid gap-1">
              <FieldLabel className="text-xs font-medium text-ink">{field.label}</FieldLabel>
              {field.kind === "series" ? (
                <>
                  <Textarea
                    {...props}
                    className={`${fieldClass} font-mono`}
                    rows={5}
                    spellCheck={false}
                  />
                  <FieldDescription className="text-xs leading-5 text-subtle">
                    Вставьте 2–12 строк из таблицы или введите по одной паре метка и число через
                    точку с запятой.
                  </FieldDescription>
                </>
              ) : (
                <Input {...props} />
              )}
            </Field>
          );
        })}
      {presets && (
        <div className="grid gap-1">
          <span className="text-xs font-medium text-ink">Анимация шаблона</span>
          <StudioSelect
            label="Анимация шаблона"
            value={config.motion ?? "none"}
            options={[
              { value: "none", label: "Исходная анимация" },
              ...presets.map(({ id, name }) => ({ value: id as PresetId, label: name })),
            ]}
            onChange={(value) =>
              onChange({ ...config, motion: value === "none" ? undefined : value })
            }
            className="w-full"
          />
        </div>
      )}
      {motionError && <p className="text-xs text-subtle">Каталог анимации недоступен.</p>}
      {template.supportsLogo && (
        <TemplateLogo logo={config.logo} onChange={(logo) => onChange({ ...config, logo })} />
      )}
    </div>
  );
}

function TemplateLogo({ logo, onChange }: { logo?: Logo; onChange: (logo?: Logo) => void }) {
  const [library, setLibrary] = useState<Library>();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const folder = localStorage.getItem("bestgen.library");
    if (folder) {
      void apiRequest<Library>("/library/open", "POST", { folder }).then(
        (value) => {
          if (active) setLibrary(value);
        },
        () => {
          if (active) setError("Не удалось открыть библиотеку логотипов.");
        },
      );
    }
    return () => {
      active = false;
    };
  }, []);

  const images =
    library?.collections.flatMap((collection) =>
      collection.assets
        .filter(
          (asset) => asset.kind === "image" && /\.(png|jpe?g|webp|svg)$/i.test(asset.filename),
        )
        .map((asset) => ({
          value: asset.id,
          label: `${collection.name} · ${asset.filename}`,
          logo: {
            folder: library.folder,
            collectionId: collection.id,
            assetId: asset.id,
            version: asset.version,
          },
        })),
    ) ?? [];
  const options = [{ value: "", label: "Знак шаблона" }, ...images];
  if (logo && !images.some((item) => item.value === logo.assetId))
    options.push({ value: logo.assetId, label: "Выбранный логотип" });

  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium text-ink">Логотип</span>
      {(images.length > 0 || logo) && (
        <StudioSelect
          label="Логотип из библиотеки"
          value={logo?.assetId ?? ""}
          options={options}
          onChange={(id) => onChange(images.find((image) => image.value === id)?.logo)}
          className="w-full"
        />
      )}
      <p className="text-xs leading-5 text-subtle">
        {error ||
          (images.length
            ? "До 2 МБ. Копия логотипа сохранится внутри HTML."
            : "Логотип можно выбрать из подключённой библиотеки.")}
      </p>
    </div>
  );
}
