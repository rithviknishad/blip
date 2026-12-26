// Adapted from ohcnetwork/care_fe (src/Utils/request/query.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import { getConfig } from "@/config";
import { reportOnline } from "@/Utils/request/connectivity";
import { getAccessToken, refreshSession } from "@/Utils/request/session";
import {
  HTTPError,
  NetworkError,
  type ApiCallArgs,
  type ApiCallOptions,
  type ApiRoute,
  type PaginatedResponse,
} from "@/Utils/request/types";
import {
  makeUrl,
  readBody,
  readErrors,
  REQUEST_TIMEOUT_MS,
} from "@/Utils/request/utils";

async function send(
  route: ApiRoute,
  options: ApiCallOptions<ApiRoute> | undefined,
  access: string | null,
) {
  const url =
    getConfig().api_url +
    makeUrl(route.path, options?.queryParams, options?.pathParams);
  const headers = new Headers(options?.headers);
  headers.set("Accept", "application/json");
  if (options?.body !== undefined)
    headers.set("Content-Type", "application/json");
  if (access) headers.set("Authorization", `Bearer ${access}`);

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: route.method,
      headers,
      body:
        options?.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options?.signal
        ? AbortSignal.any([options.signal, timeout])
        : timeout,
    });
    reportOnline(true);
    return response;
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    reportOnline(false);
    throw new NetworkError(error);
  }
}

/**
 * The only place that calls the API. An expired access token is refreshed and
 * the request sent once more. That is safe for writes too, because a repeated
 * `Blip-Command-Id` changes nothing.
 */
export async function callApi<Route extends ApiRoute>(
  route: Route,
  ...[options]: ApiCallArgs<Route>
): Promise<Route["TRes"]> {
  const looseOptions = options as ApiCallOptions<ApiRoute> | undefined;
  const access = route.noAuth ? null : getAccessToken();
  let response = await send(route, looseOptions, access);

  if (response.status === 401 && !route.noAuth) {
    await refreshSession(access);
    response = await send(route, looseOptions, getAccessToken());
  }
  if (!response.ok)
    throw new HTTPError(response.status, await readErrors(response));
  return readBody(response);
}

/** A route that does not change a place or a mission. */
type ReadRoute = ApiRoute & { write?: undefined };

/**
 * A query function for TanStack Query. It takes GET routes, and POST routes
 * that change nothing, such as asking the director. Routes marked `write` do
 * not compile here: use a command from `@/commands`.
 *
 *     useQuery({ queryKey, queryFn: query(placeApi.list) })
 */
export default function query<Route extends ReadRoute>(
  route: Route,
  ...[options]: ApiCallArgs<Route>
) {
  return (context?: { signal: AbortSignal }): Promise<Route["TRes"]> =>
    callApi(route, {
      ...options,
      signal: context?.signal,
    } as ApiCallOptions<Route>);
}

const PAGE_SIZE = 500;

/** Follows `offset` until every row is loaded. */
query.all =
  <Item>(
    route: ReadRoute & { TRes: PaginatedResponse<Item> },
    options?: Pick<ApiCallOptions<ApiRoute>, "queryParams">,
  ) =>
  async (context?: { signal: AbortSignal }): Promise<Item[]> => {
    const items: Item[] = [];
    for (;;) {
      const page = (await callApi(route as ApiRoute, {
        queryParams: {
          ...options?.queryParams,
          limit: PAGE_SIZE,
          offset: items.length,
        },
        signal: context?.signal,
      })) as PaginatedResponse<Item>;
      items.push(...page.results);
      // An empty page also stops, so a wrong `count` cannot loop forever.
      if (page.results.length === 0 || items.length >= page.count) return items;
    }
  };
