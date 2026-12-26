import { cn } from "@/lib/utils";
import { Input as InputPrimitive } from "@base-ui/react/input";
import type { ComponentProps } from "react";

/**
 * The look of every field, also of the select. The text is 16 px: iOS zooms
 * the page into any smaller field.
 */
export const fieldClasses =
  "focus-ring w-full min-w-0 rounded-md border border-hud-line-strong bg-hud-raised px-3 text-left text-field placeholder:text-ink-faint aria-invalid:border-danger disabled:opacity-50";

export function Input({ className, ...props }: InputPrimitive.Props) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(fieldClasses, "h-12", className)}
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
