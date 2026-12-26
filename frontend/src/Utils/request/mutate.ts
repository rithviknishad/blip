// Adapted from ohcnetwork/care_fe (src/Utils/request/mutate.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import { callApi } from "@/Utils/request/query";
import type {
  ApiCallArgs,
  ApiCallOptions,
  ApiRoute,
} from "@/Utils/request/types";

/**
 * Sends a write. ESLint allows this import only in `src/commands/`: everything
 * else changes places and missions with `dispatch()`.
 */
export default function mutate<Route extends ApiRoute>(
  route: Route,
  ...[options]: ApiCallArgs<Route>
) {
  return (body: Route["TBody"]): Promise<Route["TRes"]> =>
    callApi(route, { ...options, body } as ApiCallOptions<Route>);
}
