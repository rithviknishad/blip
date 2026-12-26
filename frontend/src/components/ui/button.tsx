import { cn } from "@/lib/utils";
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

/** The looks are the `.btn` and `.ib` classes of docs/design/hud.css. */
export const buttonVariants = cva(
  "select-none disabled:opacity-50 disabled:active:filter-none",
  {
    variants: {
      variant: {
        /** The one main action on screen. */
        primary: "btn go",
        secondary: "btn",
        quiet: "btn quiet",
        danger: "btn danger",
        /** A square with only an icon. Needs an `aria-label`. */
        icon: "ib",
        /** The same, floating over the map. */
        hud: "ib glass",
      },
    },
    defaultVariants: { variant: "secondary" },
  },
);

type ButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, ...props }: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant }), className)}
      {...props}
    />
  );
}
