/**
 * The server with a fake API behind it, and the official client in front. The fake API
 * is the app's own mock server, which follows docs/contracts/README.md. That one knows no
 * keys, so what an "Access token" may see and change is done here.
 */
import { createApp } from "../src/app.ts";
import type { Alert } from "@/alerts/types";
import { MockDb } from "@/mocks/db";
import { createHandlers } from "@/mocks/handlers";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { getResponse } from "msw";
import http from "node:http";
import type { AddressInfo } from "node:net";

export const KEY = `blip_agentkey_${"k".repeat(43)}`;
export const READ_ONLY_KEY = `blip_readonly_${"r".repeat(43)}`;
/** Monday in the sample world, 20 minutes before the first mission. */
export const MONDAY = "2026-12-28T06:20:00+05:30";
const API_HOST = "blip-api";
export const NO_ANSWER =
  "Blip's API did not answer, so this may be done or not. Send exactly the same call again within 10 minutes: it does nothing twice.";

export interface Sent {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Listens on a free port of this machine. */
async function listen(server: http.Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function bodyOf(request: http.IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

const error = (status: number, type: string, msg: string, loc?: string[]) =>
  Response.json({ errors: [{ type, msg, loc }] }, { status });

const PRIVATE = ["latitude", "longitude", "notes", "cell", "file"];

/** What a key gets instead of an answer for the app: null for what is private. */
function forAKey(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(forAKey);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, child]) => [
      name,
      child !== "" &&
      (PRIVATE.includes(name) || (name === "source" && "latitude" in value))
        ? null
        : forAKey(child),
    ]),
  );
}

export class FakeApi {
  readonly db = new MockDb();
  readonly keys = new Map([
    [KEY, { read_only: false }],
    [READ_ONLY_KEY, { read_only: true }],
  ]);
  readonly sent: Sent[] = [];
  /** Answers instead of the mock server when it returns something. */
  intercept: (sent: Sent) => Response | "hang up" | undefined = () => undefined;
  /** A bare status for every answer, also one that `Response` can't hold. */
  raw: number | null = null;
  readonly #handlers = createHandlers(this.db);

  readonly server = http.createServer((request, response) => {
    void (async () => {
      const { method = "GET", url = "/", headers } = request;
      const sent = { method, path: url, headers, body: await bodyOf(request) };
      this.sent.push(sent);
      if (this.raw !== null) return response.writeHead(this.raw).end();
      const answer = await this.#answer(sent);
      if (answer === "hang up") return request.socket.destroy();
      response
        .writeHead(answer.status, Object.fromEntries(answer.headers))
        .end(Buffer.from(await answer.arrayBuffer()));
    })();
  });

  async #answer(sent: Sent): Promise<Response | "hang up"> {
    const { method, path, headers, body } = sent;
    if (headers.host !== API_HOST)
      return error(400, "validation_error", "Wrong Host.");
    const key = this.keys.get(
      headers.authorization?.slice("Bearer ".length) ?? "",
    );
    if (!key) return error(401, "not_authenticated", "This key is wrong.");
    if (key.read_only && method !== "GET")
      return error(403, "permission_denied", "This key may only read.");
    const own = this.intercept(sent);
    if (own) return own;
    if (method === "PATCH" && this.#hides(path, body))
      return error(400, "validation_error", "A key can't see that.", ["notes"]);
    const request = new Request(`http://${API_HOST}${path}`, {
      method,
      headers: {
        ...(headers as Record<string, string>),
        authorization: `Bearer mock-access.${Date.now() + 60_000}.x`,
        "blip-source": "agent",
      },
      body: body || undefined,
    });
    const response = await getResponse(this.#handlers, request);
    if (!response) return error(404, "object_not_found", "No such route.");
    if (response.status !== 200 || path.includes("search_external"))
      return response;
    let answer = (await response.json()) as object;
    if (path.startsWith("/api/v1/event/?")) {
      const { results } = answer as { results: { verb: string }[] };
      const seen = results.filter(({ verb }) => verb !== "arrived");
      answer = { count: seen.length, results: seen };
    }
    return Response.json(forAKey(answer));
  }

  /** What the person does in the app meanwhile. Gives the event that it wrote. */
  async person(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body: object | undefined,
    { at, source = "form" }: { at: Date; source?: string },
  ) {
    // Later than what came before, also for a clock that counts milliseconds.
    await new Promise((resolve) => setTimeout(resolve, 2));
    const command_id = crypto.randomUUID();
    const response = await getResponse(
      this.#handlers,
      new Request(`http://${API_HOST}/api/v1/${path}`, {
        method,
        headers: {
          Authorization: `Bearer mock-access.${Date.now() + 60_000}.x`,
          "Blip-Command-Id": command_id,
          "Blip-Source": source,
          "Blip-Occurred-At": at.toISOString(),
        },
        body: body && JSON.stringify(body),
      }),
    );
    if (!response?.ok) throw new Error(`${path}: ${await response?.text()}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
    return this.db.state.events.find(
      ({ event }) => event.command_id === command_id,
    )!.event;
  }

  /** Whether this would replace notes that are there. */
  #hides(path: string, body: string) {
    const { missions, places } = this.db.state;
    const row = [...missions, ...places].find(({ id }) => path.includes(id));
    return row?.notes !== "" && "notes" in (JSON.parse(body) as object);
  }

  /**
   * What changed something: the writes, without the reads. A plan of alerts (PUT)
   * changes no mission or place, and has a test file of its own.
   */
  get writes() {
    return this.sent.filter(({ method }) => !["GET", "PUT"].includes(method));
  }

  /** Every plan of alerts that came, oldest first. */
  get plans(): Alert[][] {
    return this.sent
      .filter(({ method }) => method === "PUT")
      .map(({ body }) => JSON.parse(body) as Alert[]);
  }
}

export interface World {
  api: FakeApi;
  /** Where the MCP server is. */
  url: string;
  clock: { now: Date };
  notes: string[];
  connect: (key?: string) => Promise<Agent>;
  close: () => Promise<void>;
}

/** What a tool answered. */
export interface Answer {
  text: string;
  isError: boolean;
  // Each test knows the shape of what it asked for.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

export class Agent {
  constructor(readonly client: Client) {}

  async call(name: string, args: object = {}): Promise<Answer> {
    const result = await this.client.callTool({
      name,
      arguments: args as Record<string, unknown>,
    });
    const content = result.content as { type: string; text: string }[];
    return {
      text: content.map(({ text }) => text).join("\n"),
      isError: result.isError === true,
      data: result.structuredContent,
    };
  }

  /** The answer of a call that has to work. */
  async ok(name: string, args: object = {}) {
    const answer = await this.call(name, args);
    if (answer.isError) throw new Error(`${name}: ${answer.text}`);
    return answer.data;
  }

  /** The sentence of a call that has to be refused. */
  async refused(name: string, args: object = {}) {
    const answer = await this.call(name, args);
    if (!answer.isError) throw new Error(`${name} worked: ${answer.text}`);
    return answer.text;
  }
}

export async function connect(
  url: string,
  key: string,
  /** "legacy" is what clients spoke before the protocol of 2026-07-28. */
  mode: "auto" | "legacy" = "auto",
) {
  const client = new Client(
    { name: "test", version: "1" },
    { versionNegotiation: { mode } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  return new Agent(client);
}

export async function start(at = MONDAY, patience?: number): Promise<World> {
  const api = new FakeApi();
  const clock = { now: new Date(at) };
  const notes: string[] = [];
  const app = createApp({
    api: { url: await listen(api.server), host: API_HOST },
    now: () => clock.now,
    patience,
    note: (...parts) => notes.push(parts.join(" ")),
  });
  const url = await listen(app);
  const agents: Agent[] = [];
  return {
    api,
    url,
    clock,
    notes,
    async connect(key = KEY) {
      const agent = await connect(url, key);
      agents.push(agent);
      return agent;
    },
    async close() {
      await Promise.all(agents.map(({ client }) => client.close()));
      for (const server of [app, api.server]) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    },
  };
}

/** The IDs of the sample world. */
export const mission = (number: number) =>
  `20000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export const place = (number: number) =>
  `10000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export const [FERRY, STALL, NIGHT_RUN, PARCEL, FILTER, PLANTS, GALLERY] = [
  1, 2, 3, 4, 5, 6, 7,
].map(mission) as [string, string, string, string, string, string, string];
