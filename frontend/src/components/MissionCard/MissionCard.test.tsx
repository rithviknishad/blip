import { dispatch } from "@/commands";
import { MissionCard } from "@/components/MissionCard/MissionCard";
import {
  derivedOf,
  missionOf,
  worldOf,
} from "@/components/MissionCard/fixtures";
import type { World } from "@/world/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({ missionId: "" }));
const shown = vi.hoisted(() => ({ world: null as unknown as World }));

vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ missionId: routes.missionId }),
  useNavigate: () => () => undefined,
  Link: ({
    to,
    params: _params,
    children,
    ...props
  }: {
    to: string;
    params?: unknown;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => shown.world }));
vi.mock("@/commands", () => ({
  dispatch: vi.fn(),
  directionsUrl: () => "https://maps.test/directions",
}));

const LONG =
  "Take the whole family to the new photography exhibition at the harbour gallery";

const ferryId = "ferry";
const stallId = "stall";

function renderCard() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MissionCard />
    </QueryClientProvider>,
  );
}

const pending = () => new Promise<never>(() => undefined);
const done = {
  ok: true,
  undo: null,
  name: "complete",
  batch_id: "b",
  data: null,
};

beforeEach(() => {
  vi.mocked(dispatch).mockReset();
  vi.mocked(dispatch).mockImplementation(pending as never);
});

describe("the blocker button", () => {
  it("has the whole title as its name, and a title that is cut is shown with an ellipsis", () => {
    const blocker = missionOf(ferryId, LONG, derivedOf("upcoming"));
    const stall = missionOf(
      stallId,
      "Open the market stall",
      derivedOf("locked", { reason: "waiting_for", waiting_for: [ferryId] }),
    );
    shown.world = worldOf([blocker, stall]);
    routes.missionId = stallId;
    renderCard();

    const button = screen.getByRole("button", { name: `Go to ${LONG}` });
    expect(button).toHaveClass("min-w-0");
    expect(button.querySelector("span")).toHaveClass("truncate", "min-w-0");
  });
});

describe("a card for another mission", () => {
  it("forgets the busy state of the last mission", async () => {
    const first = missionOf("first", "Water the plot", derivedOf("available"));
    const second = missionOf(
      "second",
      "Post the parcel",
      derivedOf("available"),
    );
    shown.world = worldOf([first, second]);
    routes.missionId = "first";
    const { rerender } = renderCard();

    fireEvent.click(screen.getByRole("button", { name: /^Start/ }));
    expect(screen.getByRole("button", { name: /^Start/ })).toBeDisabled();

    routes.missionId = "second";
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MissionCard />
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("heading", { name: "Post the parcel" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: /^Start/ })).toBeEnabled();
  });
});

describe("a quick second tap", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T06:20:00Z"));
  });

  it("does not complete a mission that has just started", async () => {
    const ferry = missionOf("ferry", "Catch the ferry", derivedOf("available"));
    shown.world = worldOf([ferry]);
    routes.missionId = "ferry";
    const { rerender } = renderCard();
    vi.mocked(dispatch).mockResolvedValue(done as never);

    // Starts, and the card now shows the mission as on the way.
    const active = missionOf("ferry", "Catch the ferry", derivedOf("active"));
    shown.world = worldOf([active]);
    await act(async () => {
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <MissionCard />
        </QueryClientProvider>,
      );
    });
    const done_ = screen.getByRole("button", { name: /^Done/ });
    fireEvent.click(done_);
    expect(dispatch).not.toHaveBeenCalledWith(
      "complete",
      expect.anything(),
      expect.anything(),
    );

    vi.advanceTimersByTime(600);
    fireEvent.click(screen.getByRole("button", { name: /^Done/ }));
    expect(dispatch).toHaveBeenCalledWith(
      "complete",
      { mission_id: "ferry" },
      { source: "map" },
    );
    vi.useRealTimers();
  });
});
