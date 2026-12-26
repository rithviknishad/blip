import { fieldClasses } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface SelectOption<Value extends string> {
  value: Value;
  label: string;
  icon?: ReactNode;
}

interface SelectProps<Value extends string> {
  id?: string;
  value: Value | null;
  onValueChange: (value: Value) => void;
  options: readonly SelectOption<Value>[];
  placeholder?: string;
  className?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

export function Select<Value extends string>({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  ...triggerProps
}: SelectProps<Value>) {
  return (
    <SelectPrimitive.Root
      items={options}
      value={value}
      onValueChange={(next) => next !== null && onValueChange(next)}
    >
      <SelectPrimitive.Trigger
        className={cn(
          fieldClasses,
          "flex h-13 cursor-pointer items-center justify-between gap-2",
          className,
        )}
        {...triggerProps}
      >
        <SelectPrimitive.Value
          className="truncate data-placeholder:text-ink-faint"
          placeholder={placeholder}
        />
        <SelectPrimitive.Icon>
          <ChevronDownIcon aria-hidden className="size-5 text-ink-soft" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          className="z-50"
          sideOffset={6}
          alignItemWithTrigger={false}
        >
          <SelectPrimitive.Popup className="max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-md bg-hud-raised p-1 shadow-hud transition-opacity duration-(--t-fast) data-ending-style:opacity-0 data-starting-style:opacity-0">
            <SelectPrimitive.List>
              {options.map(({ value, label, icon }) => (
                <SelectPrimitive.Item
                  key={value}
                  value={value}
                  className="flex min-h-(--tap) items-center gap-3 rounded-sm px-3 outline-none data-highlighted:bg-hud-press [&_svg]:size-5"
                >
                  {icon}
                  <SelectPrimitive.ItemText className="flex-1">
                    {label}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator>
                    <CheckIcon aria-hidden />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
