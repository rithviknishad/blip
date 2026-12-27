import { positionAtom } from "@/atoms/position";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { CategoryTile } from "@/components/Place/categories";
import { useHoursText } from "@/components/Place/hours";
import { Pin } from "@/components/Place/Pin";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetBody, SheetFooter, SheetHeader } from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { useDistanceTo } from "@/map/route/wayAtom";
import { DiscoveredMark } from "@/map/visited/DiscoveredMark";
import type { PlaceRead } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export function PlaceList() {
  const { t, i18n } = useTranslation("place");
  const { data, error, refetch, isFetching } = useQuery(queries.places());
  const position = useAtomValue(positionAtom);
  const distanceTo = useDistanceTo();
  // The nearest first. The order is that of the first position, or the rows
  // would change places under the finger of someone who walks.
  const [origin, setOrigin] = useState(position);
  if (!origin && position) setOrigin(position);
  const places = data?.toSorted(
    (a, b) =>
      (origin ? metresBetween(origin, a) - metresBetween(origin, b) : 0) ||
      a.name.localeCompare(b.name, i18n.language),
  );

  return (
    <>
      <SheetHeader title={t("list_title")} />
      <SheetBody>
        <ConnectionNote />
        {!places && error && (
          <LoadFailed
            text={t("load_failed")}
            retrying={isFetching}
            onRetry={() => void refetch()}
          />
        )}
        {!places && !error && <LoadingRows />}
        {places?.length === 0 && (
          <EmptyState
            icon={<Pin />}
            title={t("empty_title")}
            text={t("empty_body")}
          />
        )}
        {places && places.length > 0 && (
          <ul>
            {places.map((place) => (
              <li key={place.id}>
                <PlaceRow
                  place={place}
                  distance={distanceTo(
                    place,
                    position && metresBetween(position, place),
                  )}
                />
              </li>
            ))}
          </ul>
        )}
      </SheetBody>
      <SheetFooter>
        <Link
          to="/places/search"
          className={cn(
            buttonVariants(),
            // At 320 px the two footer buttons share the row, and this one may wrap.
            "min-w-0 flex-1 whitespace-normal focus-ring",
          )}
        >
          {t("search")}
        </Link>
        <Link
          to="/places/new"
          className={cn(buttonVariants({ variant: "primary" }), "focus-ring")}
        >
          {t("add")}
        </Link>
      </SheetFooter>
    </>
  );
}

function PlaceRow({
  place,
  distance,
}: {
  place: PlaceRead;
  distance: number | null;
}) {
  const { t } = useTranslation("place");
  const hours = place.opening_rules
    .map(useHoursText())
    .map(({ days, times }) => `${days}, ${times}`);
  return (
    <Link
      to="/places/$placeId"
      params={{ placeId: place.id }}
      className="row focus-ring hover:bg-hud-raised active:bg-hud-press"
    >
      <CategoryTile category={place.category} />
      <span className="g">
        <span className="n flex items-center gap-1.5">
          <span className="truncate">{place.name}</span>
          <DiscoveredMark place={place} />
        </span>
        <span className="s truncate">
          {hours.join("; ") || t("hours_always")}
        </span>
      </span>
      {distance !== null && <span className="d">{distanceText(distance)}</span>}
    </Link>
  );
}

function LoadingRows() {
  return (
    <div aria-busy>
      {[1, 2, 3, 4, 5].map((row) => (
        <div key={row} className="row">
          <Skeleton className="size-8 rounded-md" />
          <span className="g">
            <Skeleton className="h-4.5 w-3/5" />
            <Skeleton className="mt-2 h-3.5 w-2/5" />
          </span>
        </div>
      ))}
    </div>
  );
}
