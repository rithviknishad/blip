import { cn } from "@/lib/utils";
import type { PlaceCategory } from "@/types/place/place";
import {
  BriefcaseBusinessIcon,
  BusFrontIcon,
  HeartPulseIcon,
  HouseIcon,
  LandmarkIcon,
  MapPinIcon,
  ShoppingBagIcon,
  TreePalmIcon,
  UtensilsIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<PlaceCategory, LucideIcon> = {
  home: HouseIcon,
  work: BriefcaseBusinessIcon,
  food: UtensilsIcon,
  shop: ShoppingBagIcon,
  service: WrenchIcon,
  transport: BusFrontIcon,
  outdoors: TreePalmIcon,
  culture: LandmarkIcon,
  health: HeartPulseIcon,
  other: MapPinIcon,
};

interface CategoryProps {
  category: PlaceCategory;
  className?: string;
}

export function CategoryIcon({ category, className }: CategoryProps) {
  const Icon = ICONS[category];
  return <Icon aria-hidden className={className} />;
}

/** The icon on a small dark tile, in rows and on the map. */
export function CategoryTile({ category, className }: CategoryProps) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-md bg-hud-raised text-ink-soft",
        className,
      )}
    >
      <CategoryIcon category={category} className="size-4 stroke-[1.75]" />
    </span>
  );
}
