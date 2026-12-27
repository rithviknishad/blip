import { mapThemeSettingAtom, type MapTheme } from "@/atoms/map";
import { aiOnAtom, startFlatAtom } from "@/atoms/settings";
import { aheadAtom } from "@/components/Area/auto/memory";
import { SettingsSheet } from "@/components/Settings/SettingsSheet";
import { db, server } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, isSignedIn, startSession } from "@/Utils/request/session";
import { waitingAtom } from "@/Utils/request/waiting";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    useNavigate: () => navigate,
    Link: ({
      to,
      children,
      ...props
    }: { to: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

const AI_URL = "*/api/v1/ai/status/";
const ME_URL = "*/api/v1/user/me/";
const TOKENS = { access: "mock-access.1.x", refresh: "mock-refresh.x" };
const UNREACHABLE = "Can't reach Blip. Check that your private network is on.";

let store = createStore();

function renderSheet() {
  return render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <SettingsSheet />
      </Provider>
    </QueryClientProvider>,
  );
}

/** A request that waits until the test lets it go. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}

beforeEach(() => {
  store = createStore();
  navigate.mockClear();
  startSession(TOKENS);
  reportOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  server.events.removeAllListeners();
  db.state.user.timezone = "Asia/Kolkata";
  endSession();
  reportOnline(true);
});

describe("look", () => {
  // Each look starts from another one, so a click that changes nothing fails.
  it.each<[string, MapTheme | "auto"]>([
    ["Auto", "auto"],
    ["Day", "day"],
    ["Sunset", "sunset"],
    ["Night", "night"],
  ])("%s sets the map look to %s", (label, value) => {
    store.set(mapThemeSettingAtom, value === "auto" ? "night" : "auto");
    renderSheet();
    fireEvent.click(screen.getByRole("radio", { name: label }));
    expect(store.get(mapThemeSettingAtom)).toBe(value);
  });
});

describe("switches", () => {
  it("opens the map in 2D when on", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("switch", { name: "Open the map in 2D" }));
    expect(store.get(startFlatAtom)).toBe(true);
  });

  it("unlocks the map as I travel, until I turn it off", () => {
    renderSheet();
    const ahead = screen.getByRole("switch", {
      name: "Unlock the map as I travel",
    });
    expect(ahead).toBeChecked();
    fireEvent.click(ahead);
    expect(store.get(aheadAtom)).toBe(false);
    expect(localStorage.getItem("blip.unlock-ahead")).toBe("false");
    fireEvent.click(ahead);
  });

  it("turns AI off, and the line says only Off", async () => {
    renderSheet();
    await screen.findByText("Ready, $1.25 of $10.00 this month");
    fireEvent.click(screen.getByRole("switch", { name: "Use AI" }));
    expect(store.get(aiOnAtom)).toBe(false);
    expect(await screen.findByText("Off")).toBeInTheDocument();
  });
});

describe("AI status", () => {
  it("says ready with the month's spend", async () => {
    renderSheet();
    expect(
      await screen.findByText("Ready, $1.25 of $10.00 this month"),
    ).toBeInTheDocument();
  });

  it("says the budget is used up", async () => {
    server.use(
      http.get(AI_URL, () =>
        HttpResponse.json({
          text: "limit_reached",
          stt: "ready",
          tts: "ready",
          spent_this_month: 10,
          monthly_limit: 10,
        }),
      ),
    );
    renderSheet();
    expect(
      await screen.findByText("Budget used up, $10.00 of $10.00 this month"),
    ).toBeInTheDocument();
  });

  it("shows nothing below the name after a failure", async () => {
    server.use(http.get(AI_URL, () => HttpResponse.json({}, { status: 500 })));
    renderSheet();
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Use AI" })).toBeEnabled(),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText(/this month/)).not.toBeInTheDocument();
  });

  it("the line goes when the connection goes", async () => {
    renderSheet();
    expect(
      await screen.findByText("Ready, $1.25 of $10.00 this month"),
    ).toBeInTheDocument();
    act(() => reportOnline(false));
    expect(screen.queryByText(/this month/)).not.toBeInTheDocument();
  });

  it("with AI off, sends no AI request and says only Off", async () => {
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) =>
      requests.push(request.url),
    );
    store.set(aiOnAtom, false);
    renderSheet();
    expect(await screen.findByText("Off")).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(requests.filter((url) => url.includes("/ai/"))).toEqual([]);
  });
});

describe("timezone", () => {
  /** Opens the zone list and picks one, as a user does. */
  async function pickZone(name: string) {
    const trigger = await screen.findByRole("combobox");
    await waitFor(() => expect(trigger).toHaveTextContent("Asia/Kolkata"));
    await userEvent.click(trigger);
    const option = await screen.findByRole("option", { name });
    await userEvent.hover(option);
    await userEvent.click(option);
  }

  it("saves the new zone to the server", async () => {
    renderSheet();
    await pickZone("Europe/London");
    await waitFor(() => expect(db.state.user.timezone).toBe("Europe/London"));
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toHaveTextContent("Europe/London"),
    );
  });

  it("goes back to the old zone when saving fails", async () => {
    vi.spyOn(toast, "error");
    server.use(
      http.patch(ME_URL, () => HttpResponse.json({}, { status: 500 })),
    );
    renderSheet();
    await pickZone("Europe/London");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "That didn't go through. Try again.",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toHaveTextContent("Asia/Kolkata"),
    );
    expect(db.state.user.timezone).toBe("Asia/Kolkata");
  });

  it("does one save at a time, and the field waits while it runs", async () => {
    const slow = gate();
    server.use(
      http.patch(ME_URL, async ({ request }) => {
        await slow.wait;
        const body = (await request.json()) as { timezone: string };
        db.state.user.timezone = body.timezone;
        return HttpResponse.json(db.state.user);
      }),
    );
    renderSheet();
    await pickZone("Europe/London");
    await waitFor(() => expect(screen.getByRole("combobox")).toBeDisabled());
    slow.open();
    await waitFor(() => expect(screen.getByRole("combobox")).toBeEnabled());
    expect(db.state.user.timezone).toBe("Europe/London");
  });

  it("an answer that comes after signing out changes nothing", async () => {
    vi.spyOn(toast, "error");
    const slow = gate();
    server.use(
      http.patch(ME_URL, async () => {
        await slow.wait;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderSheet();
    await pickZone("Europe/London");
    fireEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Sign out",
      }),
    );
    await waitFor(() => expect(isSignedIn()).toBe(false));
    slow.open();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("is disabled while the user's zone has not loaded, and has no empty choice", async () => {
    const slow = gate();
    server.use(
      http.get(ME_URL, async () => {
        await slow.wait;
        return HttpResponse.json(db.state.user);
      }),
    );
    renderSheet();
    const trigger = await screen.findByRole("combobox");
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    slow.open();
    await waitFor(() => expect(trigger).toBeEnabled());
    await waitFor(() => expect(trigger).toHaveTextContent("Asia/Kolkata"));
  });

  it("is disabled when offline", () => {
    reportOnline(false);
    renderSheet();
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});

describe("signing out", () => {
  it("asks first, and signs out only after the yes", async () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText("This signs you out everywhere."),
    ).toBeVisible();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(isSignedIn()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Sign out",
      }),
    );
    await waitFor(() => expect(isSignedIn()).toBe(false));
    expect(navigate).toHaveBeenCalledWith({ to: "/login", replace: true });
  });

  it("when the connection goes while the question is open, its red button is disabled and the note says why", async () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("button", { name: "Sign out" }),
    ).toBeEnabled();
    act(() => reportOnline(false));
    expect(
      within(dialog).getByRole("button", { name: "Sign out" }),
    ).toBeDisabled();
    // The question lies over it.
    expect(screen.getByRole("status", { hidden: true })).toHaveTextContent(
      `${UNREACHABLE} The timezone and signing out need a connection.`,
    );
    expect(isSignedIn()).toBe(true);
  });

  it("says what is lost while changes wait, and throws them away after the yes", async () => {
    const discard = vi.fn(() => Promise.resolve());
    store.set(waitingAtom, { count: 2, discard });
    renderSheet();
    expect(screen.getByRole("status")).toHaveTextContent(
      "2 changes will be sent.",
    );
    fireEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "2 changes were not sent yet. Signing out throws them away.",
    );
    expect(discard).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(isSignedIn()).toBe(false));
    expect(discard).toHaveBeenCalledOnce();
  });

  it("is disabled offline", () => {
    reportOnline(false);
    renderSheet();
    expect(screen.getByRole("button", { name: /^Sign out/ })).toBeDisabled();
  });
});

describe("closing", () => {
  it("goes back to the map", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(navigate).toHaveBeenCalledWith({ to: "/" });
  });
});
