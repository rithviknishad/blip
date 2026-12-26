/** The HTTP side: `/mcp` for agents and `/health` for whoever watches the container. */
import { Api, type ApiSettings } from "./api.ts";
import { serverFor, type Note } from "./mcp.ts";
import { WRONG_KEY } from "./words.ts";
import { Session } from "./world.ts";
import type { UserRead } from "@/types/user/user";
import userApi from "@/types/user/userApi";
import { HTTPError } from "@/Utils/request/types";
import { originValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import http from "node:http";

export interface AppOptions {
  api: ApiSettings;
  version?: string;
  now?: () => Date;
  note?: Note;
  /** How long a request may take to arrive, in milliseconds. */
  patience?: number;
}

/** Enough for 50 missions with long notes. */
const MAX_BODY = 512 * 1024;
const KEY = /^Bearer (blip_[a-z]{8}_[A-Za-z0-9_-]{43})$/i;
const NO_KEY =
  "Blip needs a key. The person can make one in Blip, under Settings, Agents, and it goes in the header Authorization: Bearer <key>.";

function answer(
  response: http.ServerResponse,
  status: number,
  body: object,
  headers: http.OutgoingHttpHeaders = {},
) {
  response
    .writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers,
    })
    .end(JSON.stringify(body));
}

/** An error before any tool runs, in the form of the protocol. */
function refuse(
  response: http.ServerResponse,
  status: number,
  message: string,
) {
  answer(
    response,
    status,
    { jsonrpc: "2.0", id: null, error: { code: -32_001, message } },
    status === 401 ? { "WWW-Authenticate": 'Bearer realm="blip"' } : {},
  );
}

export function createApp({
  api: settings,
  version = "dev",
  now = () => new Date(),
  note = () => {},
  patience = 30_000,
}: AppOptions) {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const { session } = authInfo?.extra as { session: Session };
      return serverFor(session, version, note);
    },
    { maxRequestBodySize: MAX_BODY, responseMode: "json", logger: {} },
  );
  const mcp = toNodeHandler(handler, { maxRequestBodySize: MAX_BODY });
  // Agents are programs and send no `Origin`. A web page does, and none may call this.
  const notFromAPage = originValidation([]);

  async function serve(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) {
    const path = request.url?.split("?")[0];
    if (path === "/health") return answer(response, 200, { status: "ok" });
    if (path !== "/mcp") return refuse(response, 404, "Agents use /mcp.");
    if (!notFromAPage(request, response)) return;

    const { authorization } = request.headers;
    const key = KEY.exec(authorization ?? "")?.[1];
    if (!key) return refuse(response, 401, authorization ? WRONG_KEY : NO_KEY);

    const api = new Api(settings, key);
    let me: UserRead;
    try {
      me = await api.call(userApi.me);
    } catch (error) {
      const ended = error instanceof HTTPError && error.status === 401;
      return ended
        ? refuse(response, 401, WRONG_KEY)
        : refuse(
            response,
            503,
            "Blip's API does not answer. Try again in a minute.",
          );
    }
    const session = new Session(api, now(), me);
    const auth = {
      token: key,
      clientId: api.prefix,
      scopes: [],
      extra: { session },
    };
    await mcp(Object.assign(request, { auth }), response);
  }

  const server = http.createServer(
    {
      // Node looks only now and then whether somebody is too slow.
      connectionsCheckingInterval: patience / 10,
      headersTimeout: patience,
      requestTimeout: patience,
    },
    (request, response) => {
      serve(request, response).catch(() => {
        if (!response.headersSent) refuse(response, 500, "Something broke.");
        else response.destroy();
      });
    },
  );
  server.on("close", () => void handler.close());
  return server;
}
