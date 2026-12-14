import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";

export function StudioSelect<Value extends string>({
  label,
  value,
  onChange,
  options,
  className = "",
  disabled,
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly { value: Value; label: string }[];
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select<Value>
      value={value}
      disabled={disabled}
      onValueChange={(next) => next !== null && onChange(next)}
    >
      <SelectTrigger
        aria-label={label}
        className={`inline-flex min-h-9 min-w-0 max-w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-edge bg-raised px-3 text-sm font-medium text-ink transition-none hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus after:hidden disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <SelectValue className="min-w-0 truncate text-left">
          {options.find((option) => option.value === value)?.label}
        </SelectValue>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
      </SelectTrigger>
      <SelectContent className="z-[70] max-h-[min(20rem,var(--available-height))] min-w-[max(9rem,var(--anchor-width))] max-w-[min(26rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-edge bg-panel p-1 text-ink shadow-xl">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm wrap-anywhere data-highlighted:bg-control-hover data-selected:font-semibold data-selected:text-focus"
          >
            {option.label}
            <SelectItemIndicator className="shrink-0">
              <Check size={15} aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
