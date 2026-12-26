import { briefKey } from "@/ai/brief";
import { plainLine } from "@/ai/plainLine";
import { idOf, mission, world as worldOf } from "@/ai/testWorld";
import { aiOnAtom } from "@/atoms/settings";
import { Brief } from "@/components/Director/Brief";
import { CommandBar } from "@/components/Director/CommandBar";
import {
  directorAtom,
  lineShownAtAtom,
} from "@/components/Director/useDirector";
import { server } from "@/mocks/server";
import { queryClient } from "@/Utils/request/queryClient";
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
});
