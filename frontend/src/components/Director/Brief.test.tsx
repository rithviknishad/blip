import { briefKey } from "@/ai/brief";
import { plainLine } from "@/ai/plainLine";
import { planAtom } from "@/ai/replan/confirmPlan";
import { idOf, mission, world as worldOf } from "@/ai/testWorld";
import { aiOnAtom } from "@/atoms/settings";
import { Brief } from "@/components/Director/Brief";
import { CommandBar } from "@/components/Director/CommandBar";
import {
  directorAtom,
  lineShownAtAtom,
} from "@/components/Director/useDirector";
import { server } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: { world: null as World | null },
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => state.world }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
  useNavigate: () => vi.fn(),
}));

const store = getDefaultStore();

function renderBrief() {
  return render(
    <QueryClientProvider client={queryClient}>
      <Brief />
    </QueryClientProvider>,
  );
}

const ferry = mission(1, {
  title: "Catch the ferry",
  derived: { status: "active" },
});

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  queryClient.clear();
  store.set(aiOnAtom, true);
  store.set(directorAtom, {
    phase: "idle",
    text: "",
    earlier: [],
    line: null,
    answers: [],
  });
  store.set(lineShownAtAtom, null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Brief", () => {
  it("doesn't say that it thinks while a plan waits for my yes", () => {
    state.world = worldOf({ missions: [ferry] });
    store.set(directorAtom, (now) => ({ ...now, phase: "thinking" }));
    renderBrief();
    expect(screen.getByText("Thinking…")).toBeVisible();
    act(() => store.set(planAtom, { effects: [], answer: vi.fn() }));
    expect(screen.queryByText("Thinking…")).toBeNull();
    act(() => store.set(planAtom, null));
    expect(screen.getByText("Thinking…")).toBeVisible();
  });

  it("shows the plain line at once, then the brief replaces it", async () => {
    state.world = worldOf({ missions: [ferry] });
    server.use(
      http.post("*/api/v1/ai/brief/", () =>
        HttpResponse.json({
          headline: "Catch the ferry first.",
          next_mission_id: idOf(1),
          reason: "It is the next one.",
          order: [idOf(1)],
        }),
      ),
    );
    renderBrief();
    expect(screen.getByText(plainLine(state.world))).toBeInTheDocument();
    expect(
      await screen.findByText("Catch the ferry first. It is the next one."),
    ).toBeInTheDocument();
  });

  it("does not show a brief that names a locked mission", async () => {
    const locked = mission(2, {
      title: "Open the stall",
      derived: { status: "locked" },
    });
    state.world = worldOf({ missions: [ferry, locked] });
    server.use(
      http.post("*/api/v1/ai/brief/", () =>
        HttpResponse.json({
          headline: "Open the stall now.",
          next_mission_id: idOf(2),
          reason: "It is open.",
          order: [idOf(2), idOf(1)],
        }),
      ),
    );
    renderBrief();
    await waitFor(() =>
      expect(
        queryClient.getQueryState(["brief", briefKey(state.world!)])?.status,
      ).toBe("success"),
    );
    expect(screen.getByText(plainLine(state.world!))).toBeInTheDocument();
    expect(screen.queryByText("Open the stall now. It is open.")).toBeNull();
  });

  it("shows the director's line first, and lets it go after 60 seconds", () => {
    vi.useFakeTimers();
    state.world = worldOf({ missions: [ferry] });
    store.set(directorAtom, {
      phase: "idle",
      text: "",
      earlier: [],
      line: "Ferry at 6:40.",
      answers: [],
    });
    store.set(lineShownAtAtom, Date.now());
    renderBrief();
    expect(screen.getByText("Ferry at 6:40.")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(screen.getByText("Ferry at 6:40.")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.queryByText("Ferry at 6:40.")).toBeNull();
    expect(screen.getByText(plainLine(state.world))).toBeInTheDocument();
  });

  it("with AI off, no request goes to ai/command or ai/brief", async () => {
    store.set(aiOnAtom, false);
    state.world = worldOf({ missions: [ferry] });
    const asked: string[] = [];
    server.use(
      http.post("*/api/v1/ai/command/", ({ request }) => {
        asked.push(new URL(request.url).pathname);
        return HttpResponse.json({});
      }),
      http.post("*/api/v1/ai/brief/", ({ request }) => {
        asked.push(new URL(request.url).pathname);
        return HttpResponse.json({});
      }),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <Brief />
        <CommandBar />
      </QueryClientProvider>,
    );
    expect(screen.getByText(plainLine(state.world))).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Tell me what to do" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Talk to Blip" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Blip's AI is off. Turn it on in settings, or add missions by form.",
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked).toEqual([]);
  });

  it("is hidden with no missions, and while the day loads, but its live region is always there", () => {
    state.world = worldOf({ missions: [] });
    const { container } = renderBrief();
    expect(container.querySelector("[aria-live='polite']")).not.toBeNull();
    expect(screen.queryByText("Reading your day…")).toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });

  it("is hidden while the world is still loading", () => {
    state.world = worldOf({ ready: false, missions: [ferry] });
    const { container } = renderBrief();
    expect(container.querySelector("[aria-live='polite']")).not.toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });

  it("asks for the brief only after the status has answered", async () => {
    state.world = worldOf({ missions: [ferry] });
    let releaseStatus: () => void = () => undefined;
    const asked: string[] = [];
    server.use(
      http.get("*/api/v1/ai/status/", async () => {
        await new Promise<void>((resolve) => (releaseStatus = resolve));
        return HttpResponse.json({
          text: "ready",
          stt: "ready",
          tts: "ready",
          spent_this_month: 1,
          monthly_limit: 10,
        });
      }),
      http.post("*/api/v1/ai/brief/", () => {
        asked.push("brief");
        return HttpResponse.json({
          headline: "Next.",
          next_mission_id: idOf(1),
          reason: "Now.",
          order: [idOf(1)],
        });
      }),
    );
    renderBrief();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked).toEqual([]);
    await act(async () => releaseStatus());
    await waitFor(() => expect(asked).toEqual(["brief"]));
  });

  it.each([
    ["off", "off"],
    ["limit reached", "limit_reached"],
  ])("never asks for the brief when the status says %s", async (_, status) => {
    state.world = worldOf({ missions: [ferry] });
    const asked: string[] = [];
    server.use(
      http.get("*/api/v1/ai/status/", () =>
        HttpResponse.json({
          text: status,
          stt: "ready",
          tts: "ready",
          spent_this_month: 10,
          monthly_limit: 10,
        }),
      ),
      http.post("*/api/v1/ai/brief/", () => {
        asked.push("brief");
        return HttpResponse.json({});
      }),
    );
    renderBrief();
    expect(
      await screen.findByText(plainLine(state.world!)),
    ).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked).toEqual([]);
  });

  it("is not asked for while the server is unreachable", async () => {
    state.world = worldOf({ missions: [ferry] });
    reportOnline(false);
    const asked: string[] = [];
    server.use(
      http.post("*/api/v1/ai/brief/", () => {
        asked.push("brief");
        return HttpResponse.json({});
      }),
    );
    renderBrief();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked).toEqual([]);
    expect(screen.getByText(plainLine(state.world!))).toBeInTheDocument();
    reportOnline(true);
  });
});
