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

/** One choice out of a few short words, side by side. More than 4 take two rows. */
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
        "flex flex-wrap gap-0.5 rounded-md border border-hud-line bg-hud-raised p-0.5",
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
          className={cn(
            "grid min-h-(--tap) flex-1 cursor-pointer place-items-center rounded-sm px-1.5 text-center text-sm font-medium focus-ring data-checked:bg-hud-press data-checked:text-ink data-checked:shadow-[0_0_0_1px_var(--hud-line-strong)]",
            options.length > 4 && "basis-[30%]",
          )}
        >
          {label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
