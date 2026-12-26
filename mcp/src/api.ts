/** Blip's API, for one agent. The key goes along with every request and nowhere else. */
import {
  HTTPError,
  NetworkError,
  type ApiRoute,
  type QueryParams,
} from "@/Utils/request/types";
import { makeUrl, readBody, readErrors } from "@/Utils/request/utils";
import http from "node:http";
import https from "node:https";

export interface ApiSettings {
  /** Where the API is, such as `http://api:8000`. */
  url: string;
  /** The `Host` that the API answers to. `fetch` can't set it, so this uses `http`. */
  host: string;
}

export interface ApiRequest {
  pathParams?: Record<string, string>;
  queryParams?: QueryParams;
  body?: unknown;
  headers?: Record<string, string>;
}

const PAGE = 500;
const TIMEOUT_MS = 20_000;
/** Blip's own AI thinks for a while. */
const AI_TIMEOUT_MS = 110_000;

export class Api {
  readonly #settings: ApiSettings;
  readonly #key: string;

  constructor(settings: ApiSettings, key: string) {
    this.#settings = settings;
    this.#key = key;
  }

  /** The visible start of the key, which tells keys apart and opens nothing. */
  get prefix() {
    return this.#key.slice(0, this.#key.indexOf("_", "blip_".length));
  }

  async call<Route extends ApiRoute>(
    route: Route,
    { pathParams, queryParams, body, headers }: ApiRequest = {},
  ): Promise<Route["TRes"]> {
    const response = await this.#send(
      route.method,
      makeUrl(route.path, queryParams, pathParams),
      body === undefined ? undefined : JSON.stringify(body),
      headers,
    );
    if (!response.ok)
      throw new HTTPError(response.status, await readErrors(response));
    return readBody(response);
  }

  /** Every row of a list, page by page. */
  async all<Item>(
    route: ApiRoute<{ count: number; results: Item[] }>,
    queryParams?: ApiRequest["queryParams"],
  ): Promise<Item[]> {
    const items: Item[] = [];
    for (;;) {
      const { count, results } = await this.call(route, {
        queryParams: { ...queryParams, limit: PAGE, offset: items.length },
      });
      items.push(...results);
      if (results.length === 0 || items.length >= count) return items;
    }
  }

  #send(
    method: string,
    path: string,
    body: string | undefined,
    headers: Record<string, string> = {},
  ) {
    const url = new URL(path, this.#settings.url);
    const { request } = url.protocol === "https:" ? https : http;
    const timeout = path.includes("/ai/") ? AI_TIMEOUT_MS : TIMEOUT_MS;
    return new Promise<Response>((resolve, reject) => {
      const outgoing = request(url, {
        method,
        signal: AbortSignal.timeout(timeout),
        headers: {
          ...headers,
          Accept: "application/json",
          Authorization: `Bearer ${this.#key}`,
          Host: this.#settings.host,
          ...(body !== undefined && {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
          }),
        },
      });
      const fail = (error: Error) => reject(new NetworkError(error));
      outgoing.on("error", fail).on("response", (incoming) => {
        const chunks: Buffer[] = [];
        incoming
          .on("error", fail)
          .on("data", (chunk: Buffer) => chunks.push(chunk))
          .on("end", () => {
            const status = incoming.statusCode ?? 500;
            // It refuses a status such as 304. Thrown here, that would stop the server.
            try {
              resolve(
                new Response(status === 204 ? null : Buffer.concat(chunks), {
                  status,
                  headers: {
                    "Content-Type": incoming.headers["content-type"] ?? "",
                  },
                }),
              );
            } catch (error) {
              fail(error as Error);
            }
          });
      });
      outgoing.end(body);
    });
  }
}
