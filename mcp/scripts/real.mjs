/** What an agent does in a day, against the real API. Run by check-real.sh. */
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { BLIP_API, BLIP_MCP, BLIP_USERNAME, BLIP_PASSWORD } = process.env;
const sample = JSON.parse(
  readFileSync(
    new URL("../../docs/contracts/sample-world.json", import.meta.url),
    "utf8",
  ),
);
const said = [];
const ok = (text) => console.log(`OK  ${text}`);

/** The API itself, as the app calls it. */
async function api(method, path, token, body) {
  // `fetch` can't send the name blip-api, so this goes through node:http.
  const { request } = await import("node:http");
  return new Promise((resolve, reject) => {
    const outgoing = request(new URL(`/api/v1/${path}`, BLIP_API), {
      method,
      headers: {
        Host: "blip-api",
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
    outgoing.on("error", reject).on("response", async (incoming) => {
      const text = (await incoming.toArray()).join("");
      resolve({
        status: incoming.statusCode,
        body: text ? JSON.parse(text) : null,
      });
    });
    outgoing.end(body && JSON.stringify(body));
  });
}

async function connect(key) {
  const client = new Client(
    { name: "real", version: "1" },
    { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", BLIP_MCP), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    said.push(text);
    return { text, isError: result.isError, ...result.structuredContent };
  };
  return { client, call };
}

const login = await api("POST", "auth/login/", null, {
  username: BLIP_USERNAME,
  password: BLIP_PASSWORD,
});
const { access } = login.body;
const made = await api("POST", "user/token/", access, { name: "Real agent" });
assert.equal(made.status, 200);
const { token: key, id: keyId, prefix } = made.body;
ok(`a key is made, and shown once: ${prefix}_...`);

const { client, call } = await connect(key);
ok(
  `the agent is in, with protocol ${client.getNegotiatedProtocolVersion()} and ${(await client.listTools()).tools.length} tools`,
);
const day = await call("get_day");
assert.equal(day.isError, undefined, day.text);
ok(
  `get_day: ${day.weekday}, objective "${day.objective.title}" (${day.objective.why}). ${day.objective.because}`,
);

const missions = [
  { ref: "new-1", title: "Buy paint", kind: "main" },
  { title: "Paint the door", kind: "main", after: ["new-1"] },
];
const added = await call("add_missions", { missions });
const [paint, door] = added.missions;
assert.deepEqual([paint.status, door.status], ["available", "locked"]);
ok(`${added.done} "${door.title}" is ${door.status}: ${door.why}`);

const again = await call("add_missions", { missions });
assert.deepEqual(
  again.missions.map(({ id }) => id),
  [paint.id, door.id],
);
const { total } = await call("list_missions");
assert.equal(total, sample.missions.length + 2);
ok(`the same call again: ${again.done}`);

const started = await call("start_mission", { mission_id: paint.id });
assert.equal(started.missions[0].status, "active");
ok(started.done);
const finished = await call("complete_mission", { mission_id: paint.id });
assert.equal(finished.missions[0].status, "done");
assert.partialDeepStrictEqual(finished.also_changed, [
  { id: door.id, was: "locked", status: "available" },
]);
ok(`${finished.done} "${door.title}" was locked and is available`);

const undone = await call("undo", finished.undo);
assert.equal(undone.missions[0].status, "active");
assert.partialDeepStrictEqual(undone.also_changed, [
  { id: door.id, was: "available", status: "locked" },
]);
ok(`${undone.done} "${door.title}" is locked again`);

// A whole trip in one call, moved by a day, and back.
const later = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const trip = {
  title: "Lagoon weekend",
  starts_on: later(20),
  ends_on: later(22),
  checklist: ["Lens cloth", "Swimwear"],
  missions: [
    { ref: "new-1", title: "Reach the boathouse", kind: "main" },
    { title: "Lunch by the water", kind: "main", after: ["new-1"] },
    {
      title: "See the sunrise",
      kind: "exploration",
      starts_on: later(21),
      optional: true,
    },
  ],
};
const planned = await call("add_chapter", trip);
assert.equal(planned.isError, undefined, planned.text);
const [weekend] = planned.chapters;
assert.partialDeepStrictEqual(weekend, {
  status: "coming",
  must_be_done: "0 of 2",
  optional: "0 of 1",
});
assert.equal((await call("add_chapter", trip)).chapters[0].id, weekend.id);
ok(planned.done);
const days = async () => {
  const { starts_on, ends_on, missions } = await call("get_chapter", {
    chapter_id: weekend.id,
  });
  return [starts_on, ends_on, ...missions.map((one) => one.starts_on)];
};
const moving = { chapter_id: weekend.id, days: 1 };
const shifted = await call("move_chapter", moving);
assert.deepEqual(await days(), [21, 23, 21, 21, 22].map(later));
const unmoved = await call("undo", shifted.undo);
assert.deepEqual(await days(), [20, 22, 20, 20, 21].map(later));
ok(`${shifted.done} ${unmoved.done}`);
const ticked = await call("tick_items", {
  chapter_id: weekend.id,
  items: ["swimwear"],
});
assert.deepEqual(ticked.chapters[0].checklist, [
  { text: "Lens cloth", ticked: false },
  { text: "Swimwear", ticked: true },
]);
ok(ticked.done);
const without = await call("undo", planned.undo);
assert.equal((await call("list_chapters")).total, 0);
ok(without.done);

const other = await connect(key);
const same = { missions: [{ title: "At the same moment", kind: "chore" }] };
const both = await Promise.all([
  call("add_missions", same),
  other.call("add_missions", same),
]);
assert.equal(both[0].missions[0].id, both[1].missions[0].id);
const once = await call("list_missions", { text: "same moment" });
assert.equal(once.total, 1);
ok("the same call twice at the same moment added one mission");

// The phone is told about it at the new time: check-real.sh looks into the plan.
const boat = await call("add_missions", {
  missions: [
    {
      title: "Call the boatyard",
      kind: "main",
      starts_on: new Date(Date.now() + 2 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      window_start: "12:00",
    },
  ],
});
const moved_to = { mission_id: boat.missions[0].id, window_start: "13:00" };
assert.equal((await call("update_mission", moved_to)).changed, true);

const found = await call("search_places", { query: "lantern" });
const saved = await call("save_place", {
  name: "Noodles",
  result_id: found.results[0].result_id,
});
const places = await api("GET", "place/", access);
const noodles = places.body.results.find(({ id }) => id === saved.places[0].id);
assert.equal(noodles.source, "osm");
assert.equal(typeof noodles.latitude, "number");
ok(`${saved.done} The API has its position, and the agent never saw it`);

// The same key without the MCP server: the API itself keeps what is private.
for (const path of ["place/", `place/${noodles.id}/`, "mission/", "event/"]) {
  const answer = await api("GET", path, key);
  assert.equal(answer.status, 200, path);
  said.push(JSON.stringify(answer.body));
}
const seen = await api("GET", `place/${noodles.id}/`, key);
assert.deepEqual([seen.body.latitude, seen.body.longitude], [null, null]);
const moved = await api("PATCH", "user/me/", key, { timezone: "UTC" });
assert.equal(moved.status, 403);
ok("the key alone, without the MCP server, gets no position either");

// A map by its name, and never by its cell.
const map = await call("unlock_area", { name: "Lantern Lending Library" });
assert.equal(map.isError, undefined, map.text);
const areas = (await api("GET", "area/", access)).body.results;
assert.ok(areas.length > 0);
assert.ok(areas.every(({ name }) => name === "Lantern Lending Library"));
// Not even the list: areas come by themselves on a ride, so their names say where I was.
assert.equal((await api("GET", "area/", key)).status, 403);
const byCell = { cell: areas[0].cell, name: "" };
assert.equal((await api("POST", "area/", key, byCell)).status, 403);
for (const { cell } of areas) assert.ok(!said.join().includes(cell));
ok(`${map.done} The key saw no cell, and can't ask with one`);

const refused = await call("delete_place", { place_id: noodles.id });
assert.equal(refused.isError, true);
ok(`without confirm: ${refused.text}`);
const gone = await call("delete_place", {
  place_id: noodles.id,
  confirm: true,
});
const back = await call("undo", gone.undo);
assert.equal(back.places[0].name, "Noodles");
ok(`${gone.done} ${back.done}`);

const asked = await call("ask_blip", { text: "Water the plants" });
assert.equal(asked.isError, true);
ok(`ask_blip: ${asked.text}`);
await call("list_places");
await call("get_history");

const reader = await api("POST", "user/token/", access, {
  name: "Reader",
  read_only: true,
});
const readOnly = await connect(reader.body.token);
assert.equal((await readOnly.call("get_day")).isError, undefined);
const no = await readOnly.call("skip_mission", { mission_id: door.id });
assert.equal(no.isError, true);
const noMap = await readOnly.call("unlock_area", { name: "Lantern" });
assert.equal(noMap.text, no.text);
ok(`a key that is read only: ${no.text}`);

for (const [method, path, body] of [
  ["POST", "user/token/", { name: "More" }],
  ["GET", "user/token/"],
  ["DELETE", `user/token/${reader.body.id}/`],
  ["POST", "auth/login/", { username: BLIP_USERNAME, password: BLIP_PASSWORD }],
  ["POST", "auth/logout/"],
])
  assert.equal((await api(method, path, key, body)).status, 403, path);
ok("a key can't make, see or end keys, sign in or sign out (403)");

const list = await api("GET", "user/token/", access);
const own = list.body.results.find(({ id }) => id === keyId);
assert.ok(own.last_used_at);
assert.ok(!JSON.stringify(list.body).includes(key.slice(14)));
assert.equal((await api("DELETE", `user/token/${keyId}/`, access)).status, 204);
await assert.rejects(call("get_day"), /wrong or was ended/);
ok("an ended key fails at once");

const text = said.join("\n");
for (const { latitude, longitude } of [...sample.places, noodles])
  for (const value of [latitude, longitude])
    for (const digits of [2, 3, 4, 5]) {
      // Not after another digit: 19.97 seconds, in the time of an answer, are no 9.97.
      const spot = new RegExp(
        `(?<!\\d)${value.toFixed(digits).replace(".", "\\.")}`,
      );
      const at = text.search(spot);
      const around = text.slice(Math.max(0, at - 60), at + 30);
      assert.ok(at < 0, `a position got out: ${around}`);
    }
ok(`no position in ${said.length} answers`);

await Promise.all(
  [client, other.client, readOnly.client].map((one) => one.close()),
);
