/**
 * The server with a fake API behind it, and the official client in front. The fake API
 * is the app's own mock server, which follows docs/contracts/README.md.
 */
import { createApp } from "../src/app.ts";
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

const error = (status: number, type: string, msg: string) =>
  Response.json({ errors: [{ type, msg }] }, { status });

export class FakeApi {
  readonly db = new MockDb();
  readonly keys = new Map([
    [KEY, { read_only: false }],
    [READ_ONLY_KEY, { read_only: true }],
  ]);
  readonly sent: Sent[] = [];
  /** Answers instead of the mock server when it returns something. */
  intercept: (sent: Sent) => Response | "hang up" | undefined = () => undefined;
  readonly #handlers = createHandlers(this.db);

  readonly server = http.createServer((request, response) => {
    void (async () => {
      const { method = "GET", url = "/", headers } = request;
      const sent = { method, path: url, headers, body: await bodyOf(request) };
      this.sent.push(sent);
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
    const request = new Request(`http://${API_HOST}${path}`, {
      method,
      headers: {
        ...(headers as Record<string, string>),
        authorization: `Bearer mock-access.${Date.now() + 60_000}.x`,
      },
      body: body || undefined,
    });
    const response = await getResponse(this.#handlers, request);
    return response ?? error(404, "object_not_found", "No such route.");
  }

  /** What changed something: the writes, without the reads. */
  get writes() {
    return this.sent.filter(({ method }) => method !== "GET");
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

export async function start(at = MONDAY): Promise<World> {
  const api = new FakeApi();
  const clock = { now: new Date(at) };
  const notes: string[] = [];
  const app = createApp({
    api: { url: await listen(api.server), host: API_HOST },
    now: () => clock.now,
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
