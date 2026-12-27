import { cn } from "@/lib/utils";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";

interface SegmentsProps<Value extends string | number> extends Omit<
  RadioGroup.Props,
  "value" | "onValueChange" | "children"
> {
  value: Value;
  onValueChange: (value: Value) => void;
  options: readonly { value: Value; label: string }[];
}

/** One choice out of at most five short words, side by side. */
export function Segments<Value extends string | number>({
  className,
  options,
  onValueChange,
  ...props
}: SegmentsProps<Value>) {
  return (
    <RadioGroup
      data-slot="segments"
      className={cn(
        "flex gap-0.5 rounded-md border border-hud-line bg-hud-raised p-0.5",
        className,
      )}
      onValueChange={(value) => onValueChange(value as Value)}
      {...props}
    >
      {options.map(({ value, label }) => (
        <Radio.Root
          key={value}
          value={value}
          aria-label={label}
          className="grid min-h-(--tap) flex-1 cursor-pointer place-items-center rounded-sm px-1 text-center text-sm font-medium text-ink-soft focus-ring hover:text-ink data-checked:bg-hud-press data-checked:text-ink data-checked:shadow-[0_0_0_1px_var(--hud-line-strong)]"
        >
          {label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
