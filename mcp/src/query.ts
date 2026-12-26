/**
 * Takes the place of the app's `Utils/request/query.ts`, which needs a browser: its
 * session is in `localStorage`. The app's commands and queries import it by that name
 * (see `paths` in tsconfig.json), and find the API of the agent through their client.
 */
import type { Api, ApiRequest } from "./api.ts";
import type { ApiRoute } from "@/Utils/request/types";
import { QueryClient } from "@tanstack/react-query";

const apis = new WeakMap<QueryClient, Api>();

/** A cache for one request of one agent. */
export function clientFor(api: Api) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  apis.set(client, api);
  return client;
}

/** What TanStack Query gives to a query function. */
interface Context {
  client: QueryClient;
}

function apiOf(context?: Context) {
  const api = context && apis.get(context.client);
  if (!api) throw new Error("Ask through a client of clientFor()");
  return api;
}

export default function query<Route extends ApiRoute>(
  route: Route,
  options?: ApiRequest,
) {
  return (context?: Context) => apiOf(context).call(route, options);
}

query.all =
  <Item>(
    route: ApiRoute<{ count: number; results: Item[] }>,
    options?: Pick<ApiRequest, "queryParams">,
  ) =>
  (context?: Context) =>
    apiOf(context).all(route, options?.queryParams);
