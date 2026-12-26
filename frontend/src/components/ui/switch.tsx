import { cn } from "@/lib/utils";
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

/** The track is 28 px high, in a target of 44 px. */
export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "relative flex h-11 w-12 shrink-0 cursor-pointer items-center rounded-full px-0.75 focus-ring before:absolute before:inset-x-0 before:h-7 before:rounded-full before:bg-hud-press before:shadow-[inset_0_0_0_1px_var(--hud-line)] before:transition-colors before:duration-(--t-fast) disabled:opacity-50 data-checked:before:bg-kind-chore",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="relative size-5.5 rounded-full bg-ink transition-transform duration-(--t-fast) data-checked:translate-x-5" />
    </SwitchPrimitive.Root>
  );
}
