// Adapted from ohcnetwork/care_fe (src/Utils/request/utils.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import type { ApiErrorItem, QueryParams } from "@/Utils/request/types";

export const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Encodes a path value as exactly one path segment, so that it can never add
 * or remove segments, or start a query string.
 */
function encodePathSegment(value: string) {
  if (value === "" || value === "." || value === "..") {
    throw new Error(`Invalid path parameter: "${value}"`);
  }
  return encodeURIComponent(value);
}

export function makeUrl(
  path: string,
  queryParams?: QueryParams,
  pathParams?: Record<string, string>,
) {
  const url = path.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = pathParams?.[key];
    if (value === undefined) throw new Error(`Missing path parameter: ${key}`);
    return encodePathSegment(value);
  });
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(queryParams ?? {})) {
    for (const item of [value].flat()) {
      if (item !== undefined && item !== null) search.append(key, `${item}`);
    }
  }
  const query = search.toString();
  return query ? `${url}?${query}` : url;
}

export async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("json")) return response.json();
  if (/^(audio|image)\//.test(type)) return response.blob();
  return (await response.text()) || null;
}

function isErrorItem(item: unknown): item is ApiErrorItem {
  return (
    typeof item === "object" &&
    item !== null &&
    "msg" in item &&
    typeof item.msg === "string"
  );
}

/** The `errors` of a failed response, or an empty list when it has none. */
export async function readErrors(response: Response): Promise<ApiErrorItem[]> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("errors" in body))
      return [];
    return Array.isArray(body.errors) ? body.errors.filter(isErrorItem) : [];
  } catch {
    return [];
  }
}
