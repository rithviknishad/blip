/**
 * The shared queries: one key and one loader for each kind of data. Commands
 * update these keys, so components must read through them.
 *
 *     const places = useQuery(queries.places());
 */
import aiApi from "@/types/ai/aiApi";
import areaApi from "@/types/area/areaApi";
import chapterApi from "@/types/chapter/chapterApi";
import eventApi from "@/types/event/eventApi";
import missionApi from "@/types/mission/missionApi";
import placeApi from "@/types/place/placeApi";
import userApi from "@/types/user/userApi";
import query from "@/Utils/request/query";
import { queryOptions } from "@tanstack/react-query";

/** Saved on the device, so the app opens with it when offline. */
const persist = { persist: true } as const;

export const queries = {
  places: () =>
    queryOptions({
      queryKey: ["places"],
      queryFn: query.all(placeApi.list),
      meta: persist,
    }),
  missions: () =>
    queryOptions({
      queryKey: ["missions"],
      queryFn: query.all(missionApi.list),
      meta: persist,
    }),
  chapters: () =>
    queryOptions({
      queryKey: ["chapters"],
      queryFn: query.all(chapterApi.list),
      meta: persist,
    }),
  /** Newest first. Only those that can still change a status, not all history. */
  events: () =>
    queryOptions({
      queryKey: ["events"],
      queryFn: query.all(eventApi.list, {
        queryParams: { for_status: true },
      }),
      meta: persist,
    }),
  me: () =>
    queryOptions({
      queryKey: ["me"],
      queryFn: query(userApi.me),
      meta: persist,
    }),
  /** The unlocked areas, and those on their way. */
  areas: () =>
    queryOptions({
      queryKey: ["areas"],
      queryFn: query.all(areaApi.list),
      meta: persist,
    }),
  aiStatus: () =>
    queryOptions({ queryKey: ["ai-status"], queryFn: query(aiApi.status) }),
};
