import { mapThemeSettingAtom } from "@/atoms/map";
import { aiOnAtom, startFlatAtom } from "@/atoms/settings";
import { SettingsSheet } from "@/components/Settings/SettingsSheet";
import { db, server } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, isSignedIn, startSession } from "@/Utils/request/session";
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

beforeEach(() => {
  store = createStore();
  navigate.mockClear();
  startSession(TOKENS);
  reportOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  db.state.user.timezone = "Asia/Kolkata";
  endSession();
  reportOnline(true);
});

describe("look", () => {
  it.each([
    ["Follow the time", "auto"],
    ["Day", "day"],
    ["Sunset", "sunset"],
    ["Night", "night"],
  ])("%s sets the map look to %s", (name, value) => {
    renderSheet();
    fireEvent.click(screen.getByRole("radio", { name }));
    expect(store.get(mapThemeSettingAtom)).toBe(value);
  });
});

describe("switches", () => {
  it("opens the map in 2D when on", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("switch", { name: "Open the map in 2D" }));
    expect(store.get(startFlatAtom)).toBe(true);
  });

  it("turns AI off, and the word says so", async () => {
    renderSheet();
    await screen.findByText(/Ready, \$1\.25 of \$10\.00 this month/);
    fireEvent.click(screen.getByRole("switch", { name: "Use AI" }));
    expect(store.get(aiOnAtom)).toBe(false);
    expect(
      await screen.findByText(/^Off, \$1\.25 of \$10\.00 this month$/),
    ).toBeInTheDocument();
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

  it("shows nothing below the name when offline", async () => {
    reportOnline(false);
    renderSheet();
    expect(screen.queryByText(/this month/)).not.toBeInTheDocument();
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
