import { getConfig, loadConfig } from "@/config";
import { server } from "@/mocks/server";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

const config = {
  api_url: "https://api.example.com/",
  tiles_base: "https://api.example.com/tiles",
  tiles_url: "/tiles/town.pmtiles",
  map_center: { latitude: 1, longitude: 2 },
  map_zoom: 12,
};
const answer = (response: () => Response) =>
  server.use(http.get("*/config.json", response));

describe("loadConfig", () => {
  it("reads the file and keeps it for the next start", async () => {
    answer(() => HttpResponse.json(config));
    await loadConfig();
    expect(getConfig()).toEqual({
      ...config,
      api_url: "https://api.example.com",
      tiles_base: "https://api.example.com/tiles/",
    });

    answer(() => HttpResponse.error());
    await expect(loadConfig()).resolves.toMatchObject({ map_zoom: 12 });
  });

  it("needs only the address of the API", async () => {
    answer(() => HttpResponse.json({ api_url: "" }));
    await expect(loadConfig()).resolves.toMatchObject({
      api_url: "",
      tiles_base: "/tiles/",
      map_center: { latitude: 0, longitude: 0 },
    });
  });

  it("fails without a file and without an earlier one", async () => {
    answer(() => HttpResponse.json({}, { status: 404 }));
    await expect(loadConfig()).rejects.toThrow("404");
    answer(() => HttpResponse.json({ tiles_url: "/x" }));
    await expect(loadConfig()).rejects.toThrow();
  });
});
