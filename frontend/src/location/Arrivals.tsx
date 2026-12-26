import { confirmAtom } from "@/atoms/confirm";
import { pickingAtom } from "@/atoms/map";
import { positionAtom } from "@/atoms/position";
import { dispatch } from "@/commands";
import { START, step, type Fix, type Target } from "@/location/arrival";
import { ArrivalNotice } from "@/location/ArrivalNotice";
import { targetsOf } from "@/location/targets";
import { watchFixes } from "@/location/watchFixes";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { useWorld } from "@/world/useWorld";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { atom, useAtomValue } from "jotai";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

/** The user has allowed the position, and the map has found one. */
const foundAtom = atom((get) => get(positionAtom) !== null);

/** Only for developers: sign in, then open `/?record`. Not in a build. */
const Recorder =
  import.meta.env.DEV && new URLSearchParams(location.search).has("record")
    ? lazy(() => import("@/location/Recorder"))
    : null;

const isTyping = () =>
  document.activeElement?.matches("input, textarea, select") ?? false;

const isSame = (a: Target, b: Target) =>
  a.id === b.id && a.occurrence_date === b.occurrence_date;

/**
 * Notices when the user gets to the place of a mission: it is recorded, and one
 * notice offers "Done". Positions stay in the memory of this component. Only
 * the mission goes out.
 */
export function Arrivals() {
  const world = useWorld();
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const picking = useAtomValue(pickingAtom);
  const asking = useAtomValue(confirmAtom) !== null;
  const found = useAtomValue(foundAtom);
  const progress = useRef(START);
  /** Where the user is, as long as the notice about it stands. */
  const [here, setHere] = useState<readonly Target[]>([]);

  const onFix = useEffectEvent((fix: Fix) => {
    const events = queryClient.getQueryData(queries.events().queryKey) ?? [];
    const targets = targetsOf(world, events);
    const { state, arrived, left } = step(
      progress.current,
      fix,
      targets,
      Date.now(),
    );
    progress.current = state;
    if (left.length > 0)
      setHere((all) => all.filter(({ id }) => !left.includes(id)));
    if (arrived.length === 0) return;

    const reached = targets.filter(({ id }) => arrived.includes(id));
    setHere((all) => [...all, ...reached]);
    for (const { id: mission_id, occurrence_date } of reached)
      void dispatch(
        "arrive",
        { mission_id, occurrence_date },
        { source: "gps" },
      );

    const active = world.missions.find(
      ({ id, derived }) => derived.status === "active" && arrived.includes(id),
    );
    if (active && path === "/" && !picking && !asking && !isTyping())
      void navigate({
        to: "/missions/$missionId",
        params: { missionId: active.id },
      });
  });
  useEffect(() => {
    if (found) return watchFixes((fix) => onFix(fix));
  }, [found]);

  // Done, skipped or moved to another time: there is nothing left to ask, also
  // when that is undone.
  const targets = targetsOf(world, []);
  const open = here.filter((item) =>
    targets.some((target) => isSame(target, item)),
  );
  if (open.length < here.length) setHere(open);

  const missions = world.missions.filter(({ id }) =>
    open.some((item) => item.id === id),
  );
  return (
    <>
      {missions.map((mission) => (
        <ArrivalNotice
          key={mission.id}
          mission={mission}
          world={world}
          named={missions.some(
            ({ id, place }) => id !== mission.id && place === mission.place,
          )}
          onGone={() =>
            setHere((all) => all.filter(({ id }) => id !== mission.id))
          }
        />
      ))}
      {Recorder && (
        <Suspense>
          <Recorder />
        </Suspense>
      )}
    </>
  );
}
