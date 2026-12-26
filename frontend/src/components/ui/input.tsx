import { cn } from "@/lib/utils";
import { Input as InputPrimitive } from "@base-ui/react/input";
import type { ComponentProps } from "react";

/**
 * The look of every field, also of the select. The text is 17 px: iOS zooms
 * the page into any field under 16 px.
 */
export const fieldClasses =
  "focus-ring w-full min-w-0 rounded-[14px] border-[1.5px] border-transparent bg-hud-raised px-3.5 text-left text-md placeholder:text-ink-faint aria-invalid:border-danger disabled:opacity-50";

export function Input({ className, ...props }: InputPrimitive.Props) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(fieldClasses, "h-13", className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldClasses,
        "field-sizing-content min-h-24 resize-none py-3",
        className,
      )}
      {...props}
    />
  );
}
