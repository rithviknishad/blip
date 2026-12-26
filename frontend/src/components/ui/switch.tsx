import { cn } from "@/lib/utils";
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "flex h-11 w-16.5 shrink-0 cursor-pointer items-center rounded-full bg-hud-press px-1.5 focus-ring transition-colors duration-(--t-fast) disabled:opacity-50 data-checked:bg-kind-chore",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="size-7.5 rounded-full bg-ink transition-transform duration-(--t-fast) data-checked:translate-x-6" />
    </SwitchPrimitive.Root>
  );
}
