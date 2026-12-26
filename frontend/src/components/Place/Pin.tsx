import { CategoryIcon } from "@/components/Place/categories";
import { cn } from "@/lib/utils";
import type { PlaceCategory } from "@/types/place/place";
import pinUrl from "@design/markers/exploration-available.svg";
import type { Ref } from "react";

/** A tall pin over the exact spot, which is the middle of its foot. */
export function Pin({
  category = "other",
  className,
  footRef,
}: {
  category?: PlaceCategory;
  className?: string;
  footRef?: Ref<HTMLSpanElement>;
}) {
  return (
    <span aria-hidden className={cn("relative block w-18", className)}>
      <img src={pinUrl} alt="" className="size-18" />
      <CategoryIcon
        category={category}
        className="absolute top-5 left-1/2 size-7 -translate-x-1/2 text-ink-on-bright"
      />
      <span ref={footRef} className="pin-foot block" />
    </span>
  );
}
