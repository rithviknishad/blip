import { AlertsSheet } from "@/alerts/AlertsSheet";
import { alertDevice, type DeviceState } from "@/alerts/device";
import { db, server } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => vi.fn(),
}));

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 86_400_000}.a`,
    refresh: "mock-refresh.a",
  });
  reportOnline(true);
});

/** The page on a device in this state. */
async function open(state: DeviceState, id: string | null = null) {
  // Fresh, so that it does not look at jsdom, which can't show alerts.
  queryClient.setQueryData(alertDevice.queryKey, { state, id, endpoint: null });
  queryClient.setQueryDefaults(alertDevice.queryKey, { staleTime: Infinity });
  render(
    <QueryClientProvider client={queryClient}>
      <AlertsSheet />
    </QueryClientProvider>,
  );
  await screen.findByText("Alerts on this device");
}

it.each([
  [true, /^Your device blocks alerts from Blip\. Open its settings/],
  [false, /^This browser blocks alerts from Blip\. Tap the icon/],
])("a refused permission: installed is %s", async (installed, words) => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        matches: media === "(display-mode: standalone)" && installed,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  await open("denied");
  expect(screen.getByRole("status")).toHaveTextContent(words);
  expect(screen.queryByRole("switch")).toBeNull();
});

it("a browser without push says so", async () => {
  await open("unsupported");
  expect(screen.getByRole("status")).toHaveTextContent(
    "This browser can't show alerts.",
  );
});

it("a setting that was not saved goes back, and says so", async () => {
  const error = vi.spyOn(toast, "error");
  server.use(
    http.patch("*/api/v1/alert/settings/", () =>
      HttpResponse.json({ errors: [] }, { status: 500 }),
    ),
  );
  await open("on", "phone");
  const [five, fifteen] = screen.getAllByRole("radio");
  fireEvent.click(five);
  await vi.waitFor(() =>
    expect(error).toHaveBeenCalledWith("That didn't work. Try again."),
  );
  await vi.waitFor(() => expect(fifteen).toBeChecked());
  expect(db.state.alertSettings.minutes_before).toBe(15);
});

it("a test goes to this device", async () => {
  db.state.subscriptions = [{ id: "phone", endpoint: "https://push.example" }];
  await open("on", "phone");
  fireEvent.click(screen.getByRole("button", { name: "Send a test" }));
  await vi.waitFor(() => expect(db.state.alertTests).toHaveLength(1));
});
