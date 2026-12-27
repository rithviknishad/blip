import { cardSlotAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import { directionsUrl } from "@/commands";
import { Checklist } from "@/components/Checklist/Checklist";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { heightOf } from "@/components/Hud/useReach";
import { statusLine } from "@/components/MissionCard/statusLine";
import { useTapGuard } from "@/components/MissionCard/tapGuard";
import { useMissionActions } from "@/components/MissionCard/useMissionActions";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { shownItems } from "@/engine/checklist";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { distanceText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useDistanceTo } from "@/map/route/wayAtom";
import { queries } from "@/Utils/request/queries";
import type { World, WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { CircleDotIcon, ClockIcon, LockIcon, XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

/** The keys of the two main actions. The buttons show the letter as a hint. */
export const START_KEY = "s";
export const DONE_KEY = "d";

/** One mission, over the map. Packet 1G. */
export function MissionCard() {
  const { missionId } = useParams({ from: "/_app/missions/$missionId/" });
  const world = useWorld();
  const { t } = useTranslation("mission");
  const navigate = useNavigate();
  const close = () => void navigate({ to: "/" });
  const mission = world.missions.find(({ id }) => id === missionId);

  let content: ReactNode;
  if (!world.ready) content = world.failed ? <Failed /> : <Loading />;
  else if (mission)
    // Keyed by the mission, so nothing of one mission carries over to the next.
    content = <Detail key={mission.id} mission={mission} world={world} />;
  else content = <Missing />;

  return (
    <CardShell label={mission?.title ?? t("list_title")} onClose={close}>
      {content}
    </CardShell>
  );
}

/**
 * The card itself. On a phone it stands on the command bar, so that Blip can be
 * told about the mission, and it tells the map how much both cover. Escape
 * closes it.
 */
function CardShell({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("common");
  const docked = useIsDocked();
  const setInsets = useSetAtom(mapInsetsAtom);
  const slot = useAtomValue(cardSlotAtom);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const card = ref.current;
    const stack = slot?.parentElement;
    if (docked || !card || !stack) return;
    const observer = new ResizeObserver(() => {
      // Hidden while the user types. The map stays where it is.
      if (card.offsetHeight === 0) return;
      setInsets({ left: 0, bottom: heightOf(stack) });
    });
    observer.observe(card);
    observer.observe(stack);
    return () => {
      observer.disconnect();
      setInsets({ left: 0, bottom: 0 });
    };
  }, [docked, slot, setInsets]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Dialogs and forms handle their own keys, as in HudSheet.
      const focused = document.activeElement;
      const ours =
        focused === document.body ||
        ref.current?.contains(focused) ||
        focused?.closest("[data-map-stage]");
      if (ours && !focused?.closest("form")) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const page = (
    <main>
      {/* The map is still the page: the card's title comes below its name. */}
      <h1 className="sr">{t("app_name")}</h1>
      <section
        ref={ref}
        aria-label={label}
        className="card glass max-lg:max-h-[min(50dvh,420px)]"
      >
        {children}
      </section>
    </main>
  );
  if (docked) return page;
  return slot && createPortal(page, slot);
}

/** Everything the card shows about one mission that the world has. */
function Detail({ mission, world }: { mission: WorldMission; world: World }) {
  const { t } = useTranslation(["mission", "hud", "chapter"]);
  const navigate = useNavigate();
  const actions = useMissionActions(mission, world);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  const { status, reason, waiting_for: waitingFor } = mission.derived;
  const place = mission.place_read;
  const writes = !actions.busy;
  const counts = useTapGuard(status);
  // A main button that was tapped too soon after a change does nothing.
  const main = (act: () => unknown) => () => {
    if (counts()) void act();
  };
  const line = statusLine(mission, world);
  const StateIcon =
    status === "locked"
      ? LockIcon
      : status === "upcoming" ||
          status === "overdue" ||
          status === "missed" ||
          status === "dormant"
        ? ClockIcon
        : CircleDotIcon;

  const distance = mission.distance_m;
  const wayThere = useDistanceTo()(place, distance);
  const parts = [
    place ? place.name : t("anywhere"),
    place && distance !== null
      ? distance <= place.arrival_radius_m
        ? t("you_are_here")
        : distanceText(wayThere ?? distance)
      : null,
    mission.estimate_minutes !== null
      ? t("estimate", { minutes: mission.estimate_minutes })
      : null,
  ].filter((part): part is string => part !== null);

  const remove = async () => {
    if (await actions.remove()) void navigate({ to: "/" });
  };

  const chapter = world.chapters.find(({ id }) => id === mission.chapter);
  const items = shownItems(
    mission,
    mission.derived,
    world.local_now.slice(0, 10),
  );

  const blocker = waitingFor[0];
  const blockerTitle =
    world.missions.find(({ id }) => id === blocker)?.title ?? "";
  const hasPlace = place !== null;
  const waiting = status === "locked" && reason === "waiting_for";

  const start = (
    <Button
      variant="primary"
      className="min-w-0 flex-1"
      data-key={START_KEY}
      disabled={!writes}
      onClick={main(actions.start)}
    >
      {t("start")}
      <kbd>{START_KEY.toUpperCase()}</kbd>
    </Button>
  );
  const done = (primary: boolean) => (
    <Button
      variant={primary ? "primary" : "secondary"}
      className={primary ? "min-w-0 flex-1" : undefined}
      data-key={DONE_KEY}
      disabled={!writes}
      onClick={primary ? main(actions.complete) : () => void actions.complete()}
    >
      {t("done")}
      <kbd>{DONE_KEY.toUpperCase()}</kbd>
    </Button>
  );
  const skip = (
    <Button
      variant="quiet"
      disabled={!writes}
      onClick={() => void actions.skip()}
    >
      {t("skip")}
    </Button>
  );
  const goToBlocker = (
    <Button
      variant="secondary"
      className="min-w-0 flex-1"
      // Going to another card writes nothing, so it is not held back.
      onClick={() =>
        void navigate({
          to: "/missions/$missionId",
          params: { missionId: blocker ?? "" },
        })
      }
      aria-label={t("go_to_blocker", { title: blockerTitle })}
    >
      <span className="block min-w-0 truncate">
        {t("go_to_blocker", { title: blockerTitle })}
      </span>
    </Button>
  );
  const directions = hasPlace && (
    <a
      href={directionsUrl(place)}
      target="_blank"
      rel="noreferrer"
      className={cn(buttonVariants({ variant: "secondary" }), "focus-ring")}
    >
      {t("directions")}
    </a>
  );

  // The main action and the others, by status, as the packet's table says.
  let mainAction: ReactNode = null;
  let others: ReactNode = null;
  if (status === "active") {
    mainAction = done(true);
    others = directions;
  } else if (
    (status === "available" || status === "upcoming" || status === "overdue") &&
    hasPlace
  ) {
    mainAction = start;
    others = (
      <>
        {done(false)}
        {skip}
      </>
    );
  } else if (
    status === "available" ||
    status === "upcoming" ||
    status === "overdue"
  ) {
    mainAction = done(true);
    others = skip;
  } else if (waiting) {
    mainAction = goToBlocker;
    others = skip;
  } else if (status === "locked") {
    others = skip;
  }

  return (
    <>
      <header className="flex items-start gap-2.5">
        <MissionIcon
          kind={mission.kind}
          status={status}
          title={mission.title}
          className="size-9.5 flex-none"
        />
        <div className="min-w-0 flex-1">
          <h2 ref={headingRef} tabIndex={-1} className="disp outline-none">
            {mission.title}
          </h2>
          <p className="sub">{parts.join(", ")}</p>
          {chapter && (
            <p className="sub">
              <Link
                to="/chapters/$chapterId"
                params={{ chapterId: chapter.id }}
                className="relative rounded-sm font-medium wrap-anywhere text-ink focus-ring before:absolute before:-inset-x-2 before:-inset-y-3 hover:underline"
              >
                {chapter.title}
              </Link>
              {mission.optional && `, ${t("chapter:optional_after")}`}
            </p>
          )}
        </div>
        <CloseLink />
      </header>
      <p
        role="status"
        className={cn(
          "state",
          line.tone === "warn" && "warn",
          line.tone === "bad" && "bad",
        )}
      >
        <StateIcon aria-hidden />
        <span>{t(line.key, line.values)}</span>
      </p>
      {items.length > 0 && (
        <Checklist
          owner={{ mission_id: mission.id }}
          items={items}
          heading="h3"
        />
      )}
      {(mainAction || others) && (
        <div className="acts">
          {mainAction}
          {others}
        </div>
      )}
      <div className="-mx-2 mt-1 -mb-2 flex items-center justify-between">
        <Link
          to="/missions/$missionId/edit"
          params={{ missionId: mission.id }}
          className="flex h-11 items-center px-2 text-sm font-medium text-ink-soft focus-ring hover:text-ink"
        >
          {t("edit")}
        </Link>
        <button
          type="button"
          disabled={!writes}
          onClick={() => void remove()}
          className="flex h-11 items-center px-2 text-sm font-medium text-danger focus-ring disabled:opacity-50"
        >
          {t("delete")}
        </button>
      </div>
    </>
  );
}

function CloseLink() {
  const { t } = useTranslation("mission");
  return (
    <Link
      to="/"
      aria-label={t("close")}
      className={cn(buttonVariants({ variant: "icon" }), "focus-ring")}
    >
      <XIcon aria-hidden />
    </Link>
  );
}

function Loading() {
  return (
    <div aria-busy className="grid gap-3">
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-13" />
    </div>
  );
}

/** Nothing saved and a try went wrong. Retrying asks for everything again. */
function Failed() {
  const { t } = useTranslation("mission");
  const queryClient = useQueryClient();
  const retrying = useIsFetching() > 0;
  return (
    <LoadFailed
      text={t("list_failed")}
      retrying={retrying}
      onRetry={() =>
        void Promise.all(
          [
            queries.missions(),
            queries.places(),
            queries.events(),
            queries.me(),
          ].map(({ queryKey }) => queryClient.invalidateQueries({ queryKey })),
        )
      }
    />
  );
}

function Missing() {
  const { t } = useTranslation("mission");
  return (
    <>
      <div className="flex justify-end">
        <CloseLink />
      </div>
      <EmptyState title={t("missing.title")} text={t("missing.text")}>
        <Link to="/missions" className={buttonVariants()}>
          {t("missing.action")}
        </Link>
      </EmptyState>
    </>
  );
}
