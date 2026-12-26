import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

/** Holds the place of something that is loading. */
export function Skeleton({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative block overflow-hidden rounded-[6px] bg-hud-press",
        className,
      )}
      {...props}
    >
      <span className="absolute inset-0 -translate-x-full animate-sweep bg-linear-to-r from-transparent via-hud-line to-transparent" />
    </span>
  );
}
