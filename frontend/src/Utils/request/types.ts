// Adapted from ohcnetwork/care_fe (src/Utils/request/types.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.

type QueryParamValue = string | number | boolean | null | undefined;

export type QueryParams = Record<
  string,
  QueryParamValue | readonly QueryParamValue[]
>;

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRoute<TData = unknown, TBody = unknown> {
  path: string;
  method: HttpMethod;
  TRes: TData;
  TBody?: TBody;
  /** Sent without a token, and never retried after a refresh. */
  noAuth?: boolean;
  /**
   * Changes a place or a mission. `query()` refuses these at compile time, so
   * the only way to call one is a command (rule 5: one write path).
   */
  write?: true;
}

type ExtractPathParams<T extends string> =
  T extends `${string}{${infer Param}}${infer Rest}`
    ? Param | ExtractPathParams<Rest>
    : never;

type PathParams<T extends string> = Record<ExtractPathParams<T>, string>;

/** `pathParams` is required exactly when the path has a `{placeholder}`. */
type PathParamsOption<Path extends string> = [ExtractPathParams<Path>] extends [
  never,
]
  ? { pathParams?: undefined }
  : { pathParams: PathParams<Path> };

export type ApiCallOptions<Route extends ApiRoute> = PathParamsOption<
  Route["path"]
> & {
  queryParams?: QueryParams;
  body?: Route["TBody"];
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

/** The options argument may be left out when nothing in it is required. */
export type ApiCallArgs<Route extends ApiRoute> = [
  ExtractPathParams<Route["path"]>,
] extends [never]
  ? [options?: ApiCallOptions<Route>]
  : [options: ApiCallOptions<Route>];

export interface ApiErrorItem {
  type: string;
  msg: string;
  loc?: (string | number)[];
}

/** The server answered with an error. `errors` follows the contract. */
export class HTTPError extends Error {
  readonly status: number;
  readonly errors: ApiErrorItem[];

  constructor(status: number, errors: ApiErrorItem[]) {
    super(errors[0]?.msg ?? `HTTP ${status}`);
    this.name = "HTTPError";
    this.status = status;
    this.errors = errors;
  }
}

/** The server could not be reached, or did not answer in time. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("Network error", { cause });
    this.name = "NetworkError";
  }
}

export interface PaginatedResponse<TItem> {
  count: number;
  results: TItem[];
}

/** Carries a type in an API object. The value is never read. */
export function Type<T>(): T {
  return {} as T;
}
