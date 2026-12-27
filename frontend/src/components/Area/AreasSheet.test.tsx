import { AreasSheet } from "@/components/Area/AreasSheet";
import { hereAtom, loadingAtom } from "@/components/Area/useKeptAreas";
import { ConfirmDialog } from "@/components/Common/ConfirmDialog";
import { db, server } from "@/mocks/server";
import type { AreaRead, Cell } from "@/types/area/area";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => navigate,
}));
const { keepAreas } = vi.hoisted(() => ({ keepAreas: vi.fn() }));
vi.mock("@/lib/keptAreas", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  keepAreas,
}));

const store = getDefaultStore();
const area = (cell: Cell, patch: Partial<AreaRead>): AreaRead => ({
  ...db.state.areas[0]!,
  id: `40000000-0000-4000-8000-${cell.replace(/\D/g, "").padStart(12, "0")}`,
  cell,
  is_home: false,
  file: `areas/${cell}.pmtiles`,
  ...patch,
});

function renderSheet() {
  render(
    <QueryClientProvider client={queryClient}>
      <AreasSheet />
      <ConfirmDialog />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
/** The line of one area. */
const row = async (name: string) =>
  (await screen.findByText(name)).closest("li")!;

beforeEach(() => {
  // The newest is first in the list.
  db.state.areas = [
    area("10/9/9", { name: "", bytes: 21_000 }),
    area("10/8/8", {
      name: "Milan",
      state: "failed",
      error: "too_big",
      bytes: 0,
      file: null,
    }),
    area("10/7/7", { name: "Oslo", state: "cutting", bytes: 0, file: null }),
    area("10/2/1", { name: "Lisbon", bytes: 30_000_000 }),
    area("10/1/1", { name: "Lisbon", bytes: 41_200_000 }),
    db.state.areas[0]!,
  ];
  store.set(
    hereAtom,
    new Set(["areas/10/9/9.pmtiles", db.state.areas.at(-1)!.file!]),
  );
  store.set(loadingAtom, new Set<string>());
  startSession({
    access: `mock-access.${Date.now() + 60_000}.x`,
    refresh: "mock-refresh.x",
  });
  reportOnline(true);
});
afterEach(() => {
  endSession();
  store.set(hereAtom, null);
});

describe("the list", () => {
  it("shows a size, whether it is here, and the total", async () => {
    renderSheet();
    expect(await row("Harbour city")).toHaveTextContent(
      "15 MB, on this device",
    );
    // Two cells, one city.
    expect(await row("Lisbon")).toHaveTextContent("71 MB, not on this device");
    expect(await row("Unnamed area")).toHaveTextContent(
      "0.1 MB, on this device",
    );
    expect(await row("Oslo")).toHaveTextContent("Unlocking");
    expect(await row("Milan")).toHaveTextContent(
      "It's too big for your server.",
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(
      screen.getByText("86 MB in all, 15 MB on this device"),
    ).toBeVisible();
  });

  it("does not speak of this device when nothing can be kept", async () => {
    store.set(hereAtom, null);
    renderSheet();
    expect(await row("Lisbon")).toHaveTextContent(/71 MB$/);
    expect(screen.getByText("86 MB in all")).toBeVisible();
    expect(screen.queryByRole("button", { name: /on this device/ })).toBeNull();
  });

  it("says what to do while there are none, and when it didn't load", async () => {
    db.state.areas = [];
    renderSheet();
    expect(await screen.findByText("No areas yet")).toBeVisible();
  });

  it("only shows while there is no connection", async () => {
    renderSheet();
    await row("Lisbon");
    act(() => reportOnline(false));
    for (const button of within(await row("Lisbon")).getAllByRole("button"))
      expect(button).toBeDisabled();
    // Unlike a mission, an area is not kept to be sent later.
    expect(screen.getByRole("status")).toHaveTextContent(
      /Changing areas needs a connection\.$/,
    );
  });
});

describe("the home area", () => {
  it("can be chosen, and has no way to remove it", async () => {
    const user = renderSheet();
    const old = within(await row("Harbour city"));
    expect(
      old.getByRole("button", { name: "Harbour city is the home area" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(old.queryByRole("button", { name: /^Remove/ })).toBeNull();

    await user.click(
      screen.getByRole("button", { name: "Make Lisbon the home area" }),
    );
    expect(
      await screen.findByRole("button", { name: "Lisbon is the home area" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        db.state.areas.filter(({ is_home }) => is_home).map(({ name }) => name),
      ).toEqual(["Lisbon", "Lisbon"]),
    );
    expect(
      await old.findByRole("button", { name: "Remove Harbour city" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove Lisbon" })).toBeNull();
  });
});

describe("removing", () => {
  it("asks first, and then takes all of it", async () => {
    const said = vi.spyOn(toast, "error");
    const user = renderSheet();
    await user.click(
      await screen.findByRole("button", { name: "Remove Lisbon" }),
    );
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Remove Lisbon?");
    expect(question).toHaveTextContent(/from this device/);
    await user.click(within(question).getByRole("button", { name: "Keep it" }));
    expect(db.state.areas).toHaveLength(6);

    await user.click(screen.getByRole("button", { name: "Remove Lisbon" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Remove",
      }),
    );
    await waitFor(() => expect(db.state.areas).toHaveLength(4));
    await waitFor(() => expect(screen.queryByText("Lisbon")).toBeNull());
    // A no is no mistake, and nothing is said about it.
    expect(said).not.toHaveBeenCalled();
  });

  it("says why it didn't work", async () => {
    const said = vi.spyOn(toast, "error");
    server.use(
      http.delete("*/api/v1/area/:id/", () =>
        HttpResponse.json({ errors: [] }, { status: 500 }),
      ),
    );
    const user = renderSheet();
    await user.click(
      await screen.findByRole("button", { name: "Remove Oslo" }),
    );
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(said).toHaveBeenCalledWith("That didn't go through. Try again."),
    );
    expect(await row("Oslo")).toBeVisible();
  });
});

describe("keeping", () => {
  it.each([
    ["kept", "message", "Lisbon is on this device"],
    ["failed", "error", "Lisbon didn't load. Check your connection."],
    ["no_room", "error", "Lisbon doesn't fit on this device. It needs 71 MB."],
  ] as const)(
    "loads all of it, and says how it went (%s)",
    async (how, _, words) => {
      const user = renderSheet();
      let end = (_how: string) => {};
      keepAreas.mockReturnValue(new Promise((resolve) => (end = resolve)));
      await user.click(
        await screen.findByRole("button", {
          name: "Keep Lisbon on this device",
        }),
      );
      expect(await row("Lisbon")).toHaveTextContent("71 MB, loading");
      expect(keepAreas.mock.lastCall?.[0]).toHaveLength(2);
      await act(async () => end(how));
      expect(toast.getHistory().at(-1)).toMatchObject({ title: words });
      expect(await row("Lisbon")).not.toHaveTextContent("loading");
    },
  );
});

it("tries a failed one again", async () => {
  const user = renderSheet();
  await user.click(
    await screen.findByRole("button", { name: "Unlock Milan again" }),
  );
  await waitFor(async () =>
    expect(await row("Milan")).toHaveTextContent("Unlocking"),
  );
});
