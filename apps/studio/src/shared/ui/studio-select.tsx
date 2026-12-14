import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { ChevronDown } from "lucide-react";

export function StudioSelect<Value extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
  virtualFocus,
  className = "",
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly { value: Value; label: string }[];
  disabled?: boolean;
  virtualFocus?: boolean;
  className?: string;
}) {
  return (
    <Select<Value>
      value={value}
      disabled={disabled}
      virtualFocus={virtualFocus}
      onValueChange={(next) => next !== null && onChange(next)}
    >
      <SelectTrigger
        aria-label={label}
        className={`inline-flex min-h-9 max-w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-edge bg-raised px-3 text-sm font-medium text-ink transition-none hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus after:hidden ${className}`}
      >
        <SelectValue>{options.find((option) => option.value === value)?.label}</SelectValue>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
      </SelectTrigger>
      <SelectContent className="z-50 min-w-36 rounded-lg border border-edge bg-panel p-1 text-ink shadow-xl">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="cursor-pointer rounded-md px-3 py-2 text-sm data-highlighted:bg-control-hover data-selected:font-semibold"
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
