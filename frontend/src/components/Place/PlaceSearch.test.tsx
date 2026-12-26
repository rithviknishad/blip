import { positionAtom } from "@/atoms/position";
import { PlaceSearch } from "@/components/Place/PlaceSearch";
import { HudSheet } from "@/components/ui/hud-sheet";
import { db, server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  type AnyRouter,
} from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

const SEARCH_URL = "*/api/v1/place/search_external/";

/** The real screen, inside a small router with the place routes it links to. */
function renderSearch(store = createStore()): AnyRouter {
  const root = createRootRoute();
  const page = (text: string) => () => <p>{text}</p>;
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/places/search",
        component: () => (
          <HudSheet label="Places" onClose={() => {}}>
            <PlaceSearch />
          </HudSheet>
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/places",
        component: page("the place list"),
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/places/new",
        component: page("a new place"),
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/places/$placeId",
        component: page("one place"),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/places/search"] }),
  });
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return router;
}

const field = () => screen.findByRole("searchbox", { name: "Name of a place" });
const searchButton = () =>
  screen.getByRole("button", { name: "Search the map" });

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
});

describe("PlaceSearch", () => {
  it("is focused on arrival and sends no request while typing", async () => {
    let requests = 0;
    server.use(
      http.get(SEARCH_URL, () => {
        requests += 1;
        return HttpResponse.json({ results: [] });
      }),
    );
    renderSearch();
    const input = await field();
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.setup().type(input, "gallery");
    expect(requests).toBe(0);
  });

  it("shows a message for one letter and sends nothing", async () => {
    let requests = 0;
    server.use(
      http.get(SEARCH_URL, () => {
        requests += 1;
        return HttpResponse.json({ results: [] });
      }),
    );
    renderSearch();
    const user = userEvent.setup();
    await user.type(await field(), "g");
    await user.click(searchButton());
    expect(screen.getByText("Type at least 2 letters.")).toBeVisible();
    expect(requests).toBe(0);
  });

  it("lists the results, with a credit, and saves the one picked", async () => {
    const store = createStore();
    store.set(positionAtom, {
      latitude: 9.96664,
      longitude: 76.24303,
      accuracy: 12,
    });
    const router = renderSearch(store);
    const user = userEvent.setup();
    await user.type(await field(), "gallery");
    await user.click(searchButton());

    const row = await screen.findByRole("button", { name: /Harbour gallery/ });
    expect(row).toHaveTextContent("Old town");
    // The user stands where the gallery is, so the distance reads zero.
    expect(within(row).getByText("0 m")).toBeVisible();
    expect(screen.getByText("© OpenStreetMap")).toBeVisible();
    expect(screen.getByRole("list")).toBeVisible();

    const before = db.state.places.length;
    await user.click(row);
    await screen.findByText("one place");
    expect(db.state.places).toHaveLength(before + 1);
    const saved = db.state.places.at(-1)!;
    expect(saved).toMatchObject({
      name: "Harbour gallery",
      category: "culture",
      source: "osm",
    });
    expect(router.state.location.pathname).toBe(`/places/${saved.id}`);
  });

  it("does not pull the user back who leaves while a place is saved", async () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let asked = false;
    server.use(
      http.post("*/api/v1/place/", async () => {
        asked = true;
        await waiting;
        // Nothing returned: the mock's own handler answers.
      }),
    );
    const router = renderSearch();
    const user = userEvent.setup();
    await user.type(await field(), "gallery");
    await user.click(searchButton());
    const before = db.state.places.length;
    await user.click(
      await screen.findByRole("button", { name: /Harbour gallery/ }),
    );
    await waitFor(() => expect(asked).toBe(true));

    await user.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByText("the place list");
    answer();
    await waitFor(() => expect(db.state.places).toHaveLength(before + 1));
    // Time for the answer to reach the page.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(router.state.location.pathname).toBe("/places");
  });

  it("says so when nothing is found, and offers a pin", async () => {
    renderSearch();
    const user = userEvent.setup();
    await user.type(await field(), "blue door shop");
    await user.click(searchButton());
    expect(
      await screen.findByText(
        'Nothing found for "blue door shop". Drop a pin instead.',
      ),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Drop a pin" })).toHaveAttribute(
      "href",
      "/places/new",
    );
  });

  it("says so when the search fails", async () => {
    server.use(
      http.get(SEARCH_URL, () =>
        HttpResponse.json({ detail: "down" }, { status: 500 }),
      ),
    );
    renderSearch();
    const user = userEvent.setup();
    await user.type(await field(), "gallery");
    await user.click(searchButton());
    expect(
      await screen.findByText("Search isn't answering. Drop a pin instead."),
    ).toBeVisible();
  });
});
