import { dispatch } from "@/commands";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { CategoryIcon } from "@/components/Place/categories";
import { useHoursText } from "@/components/Place/hours";
import { WithPlace } from "@/components/Place/WithPlace";
import { Button, buttonVariants } from "@/components/ui/button";
import { SheetBody, SheetFooter, SheetHeader } from "@/components/ui/hud-sheet";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { cn } from "@/lib/utils";
import type { PlaceRead } from "@/types/place/place";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

export function PlaceDetail() {
  const { placeId } = useParams({ from: "/_app/places/$placeId/" });
  const navigate = useNavigate();
  const toList = () => void navigate({ to: "/places" });
  return (
    <WithPlace placeId={placeId} onBack={toList}>
      {(place) => <Detail place={place} onLeave={toList} />}
    </WithPlace>
  );
}

function Detail({ place, onLeave }: { place: PlaceRead; onLeave: () => void }) {
  const { t } = useTranslation(["place", "mission"]);
  const online = useOnline();
  const [deleting, setDeleting] = useState(false);
  const { data: missions = [] } = useQuery(queries.missions());
  const hours = place.opening_rules.map(useHoursText());
  const count = missions.filter((mission) => mission.place === place.id).length;

  const remove = async () => {
    setDeleting(true);
    // The dispatcher asks for the yes before anything happens.
    const result = await dispatch("delete_place", { place_id: place.id });
    setDeleting(false);
    if (result.ok) {
      toastWithUndo(t("deleted", { name: place.name }), result.undo);
      onLeave();
    } else if (result.error.code !== "declined") {
      toast.error(commandErrorText(result.error));
    }
  };

  return (
    <>
      <SheetHeader title={place.name} onBack={onLeave} />
      <SheetBody>
        <ConnectionNote />
        <p className="flex flex-wrap items-center gap-x-3 text-ink-soft">
          <CategoryIcon category={place.category} className="size-5" />
          {t(`categories.${place.category}`)}
          {count > 0 && <span>{t("missions_here", { count })}</span>}
        </p>
        <dl className="mt-2">
          <Fact label={t("hours")}>
            {hours.length === 0
              ? t("hours_always")
              : hours.map(({ days, times }, index) => (
                  <span
                    key={index}
                    className="flex flex-wrap justify-between gap-x-4"
                  >
                    <span>{days}</span>
                    <span>{times}</span>
                  </span>
                ))}
          </Fact>
          <Fact label={t("radius")}>
            {t("metres", { count: place.arrival_radius_m })}
          </Fact>
          {place.aliases.length > 0 && (
            <Fact label={t("aliases")}>{place.aliases.join(", ")}</Fact>
          )}
          {place.notes && (
            <Fact label={t("mission:field_notes")}>
              <span className="whitespace-pre-wrap">{place.notes}</span>
            </Fact>
          )}
        </dl>
      </SheetBody>
      <SheetFooter>
        <Link
          to="/places/$placeId/edit"
          params={{ placeId: place.id }}
          className={cn(buttonVariants({ variant: "primary" }), "focus-ring")}
        >
          {t("mission:edit")}
        </Link>
        <Button
          variant="danger"
          disabled={deleting || !online}
          onClick={() => void remove()}
        >
          {t("mission:delete")}
        </Button>
      </SheetFooter>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 border-t border-hud-line py-3">
      <dt className="text-sm font-semibold text-ink-soft">{label}</dt>
      <dd className="m-0 wrap-anywhere">{children}</dd>
    </div>
  );
}
