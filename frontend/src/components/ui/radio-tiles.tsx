import { cn } from "@/lib/utils";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ReactNode } from "react";

export interface RadioTile<Value extends string> {
  value: Value;
  label: string;
  icon: ReactNode;
}

interface RadioTilesProps<Value extends string> extends Omit<
  RadioGroup.Props,
  "value" | "onValueChange" | "children"
> {
  value: Value;
  onValueChange: (value: Value) => void;
  tiles: readonly RadioTile<Value>[];
}

/** One choice out of a few, each with a picture. A plain icon gets its size here. */
export function RadioTiles<Value extends string>({
  className,
  tiles,
  onValueChange,
  ...props
}: RadioTilesProps<Value>) {
  return (
    <RadioGroup
      data-slot="radio-tiles"
      className={cn(
        "grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2",
        className,
      )}
      onValueChange={(value) => onValueChange(value as Value)}
      {...props}
    >
      {tiles.map(({ value, label, icon }) => (
        <Radio.Root
          key={value}
          value={value}
          aria-label={label}
          className="grid min-h-16 min-w-0 cursor-pointer place-items-center content-center gap-1.5 rounded-md border border-hud-line bg-hud-raised px-1 py-2 text-center text-sm font-medium text-ink-soft focus-ring hover:bg-hud-press data-checked:border-ink data-checked:text-ink [&>svg]:size-5 [&>svg]:stroke-[1.75]"
        >
          {icon}
          <span className="max-w-full wrap-anywhere">{label}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
