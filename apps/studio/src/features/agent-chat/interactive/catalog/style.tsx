import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import {
  applyStyleAction,
  assetPath,
  colorPath,
  components,
} from "@bestgen/interactive-chat/catalog";
import { styleDocument } from "@bestgen/interactive-chat/message";
import { ColorControl, fieldLabel } from "../surface/controls";
import { StudioSelect } from "@/shared/ui/studio-select";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Paintbrush } from "lucide-react";
import { useContext, useId } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { StyleBeforeAfter, StyleMedia } from "../media/style-media";
import { useChoiceValues } from "../surface/form-values";
import { SurfaceInteraction } from "../surface/surface-interaction";

export const styleImplementations = {
  Grid: createComponentImplementation(components.Grid, ({ props, buildChild }) => (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3">
      {props.children.map((child) => (
        <div key={child} className="min-w-0">
          {buildChild(child)}
        </div>
      ))}
    </div>
  )),
  Image: createComponentImplementation(components.Image, ({ props }) => (
    <StyleMedia kind="image" file={props.src} title={props.alt} selected={props.useSelectedAsset} />
  )),
  HtmlPreview: createComponentImplementation(components.HtmlPreview, ({ props }) => (
    <StyleMedia kind="html" file={props.src} title={props.title} />
  )),
  BeforeAfter: createComponentImplementation(components.BeforeAfter, ({ props, context }) => {
    const model = context.dataContext.dataModel;
    const path = `/studioComparison_${encodeURIComponent(context.componentModel.id)}`;
    const split = useSignalValue(model.getSignal<number>(path)) ?? 50;
    return (
      <StyleBeforeAfter
        {...props}
        split={split}
        onSplitChange={(value) => model.set(path, value)}
      />
    );
  }),
  ColorPicker: createComponentImplementation(components.ColorPicker, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const value = useSignalValue(model.getSignal<string>(colorPath)) ?? "#000000";
    return (
      <Field className="grid min-w-0 gap-1.5">
        <FieldLabel className={fieldLabel}>{props.label}</FieldLabel>
        <ColorControl
          label={props.label}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          onChange={(next) => model.set(colorPath, next)}
        />
      </Field>
    );
  }),
  AssetPicker: createComponentImplementation(components.AssetPicker, ({ props, context }) => {
    const { disabled, readOnly, assets, assetIssue, responseAssetLabel, selectedAssetImage } =
      useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;

    const value = useSignalValue(model.getSignal<string>(assetPath)) ?? "";
    const options = [
      { value: "", label: "Без материала" },
      ...(assets ?? []).map((asset) => ({
        value: asset.value,
        label: `${asset.source === "library" ? "Библиотека" : "Вариант"} · ${asset.label}`,
      })),
    ];
    return (
      <Field className="grid min-w-0 gap-1.5">
        <FieldLabel className={fieldLabel}>{props.label}</FieldLabel>
        {readOnly ? (
          <p>{responseAssetLabel ?? "Без материала"}</p>
        ) : (
          <StudioSelect
            label={props.label}
            options={options}
            value={value}
            onChange={(next) => model.set(assetPath, next)}
            disabled={disabled || assets === undefined}
            className="w-full min-w-0 bg-canvas! [&>span]:truncate"
          />
        )}
        {selectedAssetImage && (
          <img
            alt={assets?.find((asset) => asset.value === value)?.label}
            src={selectedAssetImage}
            className="max-h-36 w-full rounded-lg border border-edge bg-canvas object-contain"
          />
        )}
        {!readOnly && assets === undefined && !assetIssue && (
          <p className="text-xs text-subtle">Загружаем материалы…</p>
        )}
        {assetIssue && (
          <p role="status" className="text-xs text-subtle">
            {assetIssue}
          </p>
        )}
      </Field>
    );
  }),
  ApplyStyle: createComponentImplementation(components.ApplyStyle, ({ props, context }) => {
    const {
      disabled,
      readOnly,
      busy,
      labels,
      variantName,
      assets,
      selectedAssetImage,
      responseAction,
      responseAssetLabel,
    } = useContext(SurfaceInteraction);
    const description = useId();
    const values = useChoiceValues(context.dataContext.dataModel);
    const label = labels.get(values.choice);
    const style = Object.hasOwn(props.styles, values.choice)
      ? props.styles[values.choice]
      : undefined;
    if ((readOnly && responseAction !== applyStyleAction) || !variantName) return null;
    const material =
      responseAssetLabel ?? assets?.find(({ value }) => value === values.asset)?.label;
    const target = `Заменяет документ «Стиль ролика» в варианте «${variantName}».`;
    const preview = label && style ? styleDocument(label, style, values, material) : "";
    return (
      <div className="grid min-w-0 gap-3 rounded-xl border border-edge bg-canvas p-3.5">
        <div id={description} className="min-w-0 space-y-1 text-xs leading-5 text-subtle">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <Paintbrush size={14} aria-hidden="true" />{" "}
            {readOnly ? "Применённый стиль" : "Применение стиля"}
          </p>
          {!readOnly && <p>{target}</p>}
          {label && style ? (
            <>
              <p className="font-medium text-ink">{label}</p>
              <p className="wrap-anywhere whitespace-pre-line">{style}</p>
              {values.color && <p>Акцент: {values.color}</p>}
              {material && <p>Материал: {material}</p>}
              {values.comment && (
                <p className="wrap-anywhere whitespace-pre-line">Пожелание: {values.comment}</p>
              )}
            </>
          ) : (
            <p>Выберите концепцию.</p>
          )}
        </div>
        {!readOnly && (
          <ActionButton
            className="w-full max-w-full gap-2 whitespace-normal!"
            aria-describedby={description}
            data-agent-confirm={target}
            disabled={
              disabled || busy || !style || !label || Boolean(values.asset && !selectedAssetImage)
            }
            onClick={(event) => {
              if (!event.nativeEvent.isTrusted) return;
              void context.dataContext.surface?.dispatchAction(
                { event: { name: applyStyleAction, context: values, userMessage: preview } },
                context.componentModel.id,
              );
            }}
          >
            <Paintbrush size={15} aria-hidden="true" />
            Применить стиль
          </ActionButton>
        )}
      </div>
    );
  }),
};
