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
import { Check, ChevronDown } from "lucide-react";
import { Streamdown } from "streamdown";
import { useContext } from "react";
import { SurfaceInteraction } from "../surface/surface-interaction";

export const reviewImplementations = {
  Accordion: createComponentImplementation(reviewComponents.Accordion, ({ props, buildChild }) => (
    <Accordion aria-label={props.title}>
      <AccordionItem value="details">
        <AccordionHeader>
          <AccordionTrigger className="flex w-full items-center justify-between gap-2 rounded-md p-2 text-left font-semibold focus-visible:outline-2 focus-visible:outline-focus">
            {props.title}
            <ChevronDown aria-hidden="true" size={16} />
          </AccordionTrigger>
        </AccordionHeader>
        <AccordionPanel className="min-w-0 px-2 pb-2">{buildChild(props.child)}</AccordionPanel>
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
      <label className="flex min-w-0 items-start gap-2 rounded-md p-1.5">
        <Checkbox
          checked={checked}
          disabled={disabled}
          readOnly={readOnly}
          onCheckedChange={(next) => model.set(path, next === true)}
          className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border border-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-checked:bg-focus"
        >
          <CheckboxIndicator>
            <Check size={12} aria-hidden="true" />
          </CheckboxIndicator>
        </Checkbox>
        <span className="min-w-0 wrap-anywhere">{props.label}</span>
      </label>
    );
  }),
  Markdown: createComponentImplementation(reviewComponents.Markdown, ({ props }) => (
    <div className="min-w-0 wrap-anywhere">
      <Streamdown>{props.text}</Streamdown>
    </div>
  )),
  Alert: createComponentImplementation(reviewComponents.Alert, ({ props }) => (
    <div role="note" className="rounded-md border border-edge bg-raised p-3 whitespace-pre-wrap">
      {props.text}
    </div>
  )),
  Divider: createComponentImplementation(reviewComponents.Divider, () => (
    <Separator className="h-px w-full bg-edge" />
  )),
};
