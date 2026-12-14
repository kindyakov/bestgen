import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import {
  applyStyleAction,
  assetPath,
  colorPath,
  components,
  hexPattern,
} from "@bestgen/interactive-chat/catalog";
import { styleDocument } from "@bestgen/interactive-chat/message";
import { ColorPicker, ColorPickerInput, ColorPickerSwatch } from "@ui-sdk/react/color-picker";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Paintbrush } from "lucide-react";
import { useContext, useId } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { StyleBeforeAfter, StyleMedia } from "../media/style-media";
import { useChoiceValues } from "../surface/form-values";
import { SurfaceInteraction } from "../surface/surface-interaction";

export const styleImplementations = {
  Grid: createComponentImplementation(components.Grid, ({ props, buildChild }) => (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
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
        <FieldLabel className="text-xs font-semibold text-subtle">{props.label}</FieldLabel>
        <ColorPicker
          aria-label={props.label}
          value={value}
          space="srgb"
          format="hex"
          disabled={disabled}
          readOnly={readOnly}
          onValueChange={(next, details) => {
            if (hexPattern.test(next)) model.set(colorPath, next);
            else details.cancel();
          }}
          className="flex w-fit items-center gap-2 rounded-md border border-edge bg-raised px-2 py-1"
        >
          <ColorPickerSwatch className="size-5 shrink-0 rounded border border-edge bg-(--color-picker-color)" />
          <ColorPickerInput
            aria-label={`${props.label}, HEX`}
            className="w-24 rounded-sm bg-transparent px-1 py-1 font-mono text-sm uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </ColorPicker>
      </Field>
    );
  }),
  AssetPicker: createComponentImplementation(components.AssetPicker, ({ props, context }) => {
    const { disabled, readOnly, assets, assetIssue, responseAssetLabel, selectedAssetImage } =
      useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const id = useId();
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
        <FieldLabel htmlFor={id} className="text-xs font-semibold text-subtle">
          {props.label}
        </FieldLabel>
        {readOnly ? (
          <p>{responseAssetLabel ?? "Без материала"}</p>
        ) : (
          <select
            id={id}
            aria-label={props.label}
            value={value}
            onChange={(event) => model.set(assetPath, event.currentTarget.value)}
            disabled={disabled || assets === undefined}
            className="min-h-9 w-full min-w-0 rounded-md border border-edge bg-raised px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
        {selectedAssetImage && (
          <img
            alt={assets?.find((asset) => asset.value === value)?.label}
            src={selectedAssetImage}
            className="max-h-32 w-full rounded-md bg-canvas object-contain"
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
      <div className="grid min-w-0 gap-2.5 rounded-lg border border-edge bg-raised p-3">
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
            className="w-fit max-w-full whitespace-normal"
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
            Применить стиль
          </ActionButton>
        )}
      </div>
    );
  }),
};
