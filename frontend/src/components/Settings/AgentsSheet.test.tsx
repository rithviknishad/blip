import { AgentsSheet } from "@/components/Settings/AgentsSheet";
import { db, server } from "@/mocks/server";
import type { TokenRead } from "@/types/token/token";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => navigate,
}));

const LIST_URL = "*/api/v1/user/token/";
const KEY = "blip_mock1234_only-shown-once";

const agent = (patch: Partial<TokenRead> = {}): TokenRead => ({
  id: "80000000-0000-4000-8000-000000000001",
  name: "Laptop",
  prefix: "blip_examplea",
  read_only: false,
  last_used_at: null,
  created_date: "2026-12-25T04:30:00Z",
  ...patch,
});

function renderSheet() {
  render(
    <QueryClientProvider client={queryClient}>
      <AgentsSheet />
    </QueryClientProvider>,
  );
  return userEvent.setup({ writeToClipboard: true });
}

beforeEach(() => {
  navigate.mockClear();
  startSession({
    access: `mock-access.${Date.now() + 60_000}.x`,
    refresh: "x",
  });
  reportOnline(true);
});
afterEach(() => {
  endSession();
  reportOnline(true);
});

describe("the list", () => {
  it("says what to do while there are none", async () => {
    renderSheet();
    expect(await screen.findByText("No agents yet")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add an agent" })).toBeEnabled();
  });

  it("says who may only read, and when each was used", async () => {
    vi.setSystemTime(new Date("2026-12-28T06:20:00+05:30"));
    db.state.tokens = [
      agent(),
      agent({
        id: "80000000-0000-4000-8000-000000000002",
        name: "Phone",
        read_only: true,
        last_used_at: "2026-12-27T13:10:00Z",
      }),
    ];
    startSession({
      access: `mock-access.${Date.now() + 60_000}.x`,
      refresh: "x",
    });
    renderSheet();
    const [phone, laptop] = await screen.findAllByRole("listitem");
    expect(within(laptop).getByText("Never used")).toBeVisible();
    expect(
      await within(phone).findByText("Last used yesterday, 6:40 PM, read only"),
    ).toBeVisible();
  });

  it("offers to try again when it did not load", async () => {
    server.use(
      http.get(LIST_URL, () => new HttpResponse(null, { status: 500 })),
    );
    const user = renderSheet();
    const again = await screen.findByRole("button", { name: "Try again" });
    server.resetHandlers();
    await user.click(again);
    expect(await screen.findByText("No agents yet")).toBeVisible();
  });

  it("goes back to the settings, or closes", async () => {
    const user = renderSheet();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(navigate).toHaveBeenLastCalledWith({ to: "/settings" });
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(navigate).toHaveBeenLastCalledWith({ to: "/" });
  });

  it("changes nothing without a connection", async () => {
    db.state.tokens = [agent()];
    renderSheet();
    const end = await screen.findByRole("button", { name: "End Laptop" });
    act(() => reportOnline(false));
    expect(end).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add an agent" })).toBeDisabled();
  });
});

describe("a new agent", () => {
  it("gets a key that is shown once and kept nowhere", async () => {
    const user = renderSheet();
    await user.click(screen.getByRole("button", { name: "Add an agent" }));
    await user.click(screen.getByRole("button", { name: "Make key" }));
    expect(await screen.findByText("Give it a name.")).toBeVisible();
    await user.type(screen.getByLabelText("Name"), " Laptop ");
    await user.click(screen.getByRole("switch", { name: "Read only" }));
    await user.click(screen.getByRole("button", { name: "Make key" }));

    expect(
      await screen.findByRole("heading", { name: "Key for Laptop" }),
    ).toBeVisible();
    expect(db.state.tokens).toMatchObject([
      { name: "Laptop", read_only: true },
    ]);
    expect(screen.getByText(KEY)).toBeVisible();
    const line = i18n.t("agents:command", {
      address: "http://api.test",
      key: KEY,
    });
    expect(line).toContain(
      ` mcp add --transport http blip http://api.test/mcp --header "Authorization: Bearer ${KEY}"`,
    );
    expect(screen.getByText(line)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copy the command" }));
    expect(await navigator.clipboard.readText()).toBe(line);
    expect(await screen.findByText("Copied")).toBeInTheDocument();

    const kept = () =>
      JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        queryClient
          .getQueryCache()
          .getAll()
          .map(({ state }) => state.data),
      ]);
    expect(kept()).not.toContain("only-shown-once");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText("Never used, read only")).toBeVisible();
    expect(document.body.textContent).not.toContain(KEY);
  });

  it("says so when copying is refused", async () => {
    vi.spyOn(toast, "error");
    const user = renderSheet();
    await user.click(screen.getByRole("button", { name: "Add an agent" }));
    await user.type(screen.getByLabelText("Name"), "Laptop{Enter}");
    const copy = await screen.findByRole("button", { name: "Copy the key" });
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error());
    await user.click(copy);
    expect(toast.error).toHaveBeenCalledWith(
      "Copying didn't work. Select the text instead.",
    );
  });

  it("shows the reason of the API, and keeps the name", async () => {
    const msg = "There are 20 keys already. End one first.";
    server.use(
      http.post(LIST_URL, () =>
        HttpResponse.json(
          { errors: [{ type: "validation_error", msg }] },
          { status: 400 },
        ),
      ),
    );
    const user = renderSheet();
    await user.click(screen.getByRole("button", { name: "Add an agent" }));
    await user.type(screen.getByLabelText("Name"), "Laptop{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(msg);
    expect(screen.getByLabelText("Name")).toHaveValue("Laptop");
  });
});

describe("ending a key", () => {
  it("asks first", async () => {
    db.state.tokens = [agent()];
    const user = renderSheet();
    await user.click(await screen.findByRole("button", { name: "End Laptop" }));
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent('End the key of "Laptop"?');
    await user.click(within(question).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(question).not.toBeInTheDocument());
    expect(db.state.tokens).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "End Laptop" }));
    await user.click(await screen.findByRole("button", { name: "End key" }));
    expect(await screen.findByText("No agents yet")).toBeVisible();
    expect(db.state.tokens).toEqual([]);
  });

  it("is fine when it was ended elsewhere, and says when it failed", async () => {
    vi.spyOn(toast, "error");
    db.state.tokens = [agent()];
    const user = renderSheet();
    const end = await screen.findByRole("button", { name: "End Laptop" });
    server.use(
      http.delete("*/api/v1/user/token/:id/", () =>
        HttpResponse.json({ errors: [] }, { status: 500 }),
      ),
    );
    await user.click(end);
    await user.click(await screen.findByRole("button", { name: "End key" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    server.resetHandlers();

    db.state.tokens = [];
    await user.click(await screen.findByRole("button", { name: "End Laptop" }));
    await user.click(await screen.findByRole("button", { name: "End key" }));
    expect(await screen.findByText("No agents yet")).toBeVisible();
    expect(toast.error).toHaveBeenCalledOnce();
  });
});
