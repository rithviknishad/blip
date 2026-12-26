import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Our own font sizes and shadows, so `text-ink text-lg` keeps both classes.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { shadow: ["hud", "glow-route"], font: ["body", "display"] },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
