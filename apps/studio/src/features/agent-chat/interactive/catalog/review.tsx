import { createComponentImplementation, useSignalValue } from "@a2ui/react";
import { reviewComponents } from "@bestgen/interactive-chat/review";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Separator } from "@ui-sdk/react/separator";
import { choiceRow } from "../surface/controls";
import { Check, ChevronDown, Info } from "lucide-react";
import { Streamdown } from "streamdown";
import { useContext } from "react";
import { SurfaceInteraction } from "../surface/surface-interaction";

export const reviewImplementations = {
  Accordion: createComponentImplementation(reviewComponents.Accordion, ({ props, buildChild }) => (
    <Accordion
      className="overflow-hidden rounded-lg border border-edge bg-canvas"
      aria-label={props.title}
    >
      <AccordionItem value="details">
        <AccordionHeader>
          <AccordionTrigger className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[13px] font-semibold hover:bg-control-hover [&[aria-expanded=true]>svg]:rotate-180 focus-visible:outline-2 focus-visible:outline-focus">
            {props.title}
            <ChevronDown
              aria-hidden="true"
              size={16}
              className="motion-safe:transition-transform motion-safe:duration-200"
            />
          </AccordionTrigger>
        </AccordionHeader>
        <AccordionPanel className="h-(--accordion-panel-height) min-w-0 overflow-hidden p-0 data-starting-style:h-0 data-ending-style:h-0 motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out">
          <div className="px-3 pb-3">{buildChild(props.child)}</div>
        </AccordionPanel>
      </AccordionItem>
    </Accordion>
  )),
  Checkbox: createComponentImplementation(reviewComponents.Checkbox, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const { value } = reviewComponents.Checkbox.schema.pick({ value: true }).parse({
      value: context.componentModel.properties.value,
    });
    const path = "path" in value ? value.path : value["@path"];
    const model = context.dataContext.dataModel;
    const checked = useSignalValue(model.getSignal<boolean>(path)) === true;
    return (
      <label className={choiceRow}>
        <Checkbox
          checked={checked}
          disabled={disabled}
          readOnly={readOnly}
          onCheckedChange={(next) => model.set(path, next === true)}
          className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border border-subtle bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:border-focus data-checked:bg-focus data-checked:text-canvas"
        >
          <CheckboxIndicator>
            <Check size={12} aria-hidden="true" />
          </CheckboxIndicator>
        </Checkbox>
        <span className="min-w-0 text-[13px] leading-relaxed wrap-anywhere text-subtle [&_strong]:text-ink">
          {props.label}
        </span>
      </label>
    );
  }),
  Markdown: createComponentImplementation(reviewComponents.Markdown, ({ props }) => (
    <div className="min-w-0 text-[13px] leading-relaxed wrap-anywhere text-subtle [&_strong]:text-ink">
      <Streamdown>{props.text}</Streamdown>
    </div>
  )),
  Alert: createComponentImplementation(reviewComponents.Alert, ({ props }) => (
    <div
      role="note"
      className="flex items-start gap-2.5 rounded-lg border border-focus/25 bg-focus/5 p-3 text-[13px] leading-5 whitespace-pre-wrap"
    >
      <Info size={16} className="mt-0.5 shrink-0 text-focus" aria-hidden="true" />
      {props.text}
    </div>
  )),
  Divider: createComponentImplementation(reviewComponents.Divider, () => (
    <Separator className="h-px w-full bg-linear-to-r from-transparent via-subtle/50 to-transparent" />
  )),
};
