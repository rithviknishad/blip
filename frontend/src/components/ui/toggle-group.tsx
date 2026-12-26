import { cn } from "@/lib/utils";
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";

/** Buttons that can each be on or off, such as weekdays. */
export function ToggleGroup<Value extends string>({
  className,
  ...props
}: ToggleGroupPrimitive.Props<Value>) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      className={cn("flex gap-1 rounded-md bg-hud-raised p-1", className)}
      {...props}
    />
  );
}

export function ToggleGroupItem<Value extends string>({
  className,
  ...props
}: TogglePrimitive.Props<Value>) {
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(
        "min-h-(--tap) min-w-0 flex-1 rounded-[12px] text-sm font-semibold focus-ring data-pressed:bg-ink data-pressed:text-ink-on-bright",
        className,
      )}
      {...props}
    />
  );
}
