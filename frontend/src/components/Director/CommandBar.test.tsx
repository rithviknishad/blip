import { askDirector, type Outcome } from "@/ai/director";
import { mission, world as worldOf } from "@/ai/testWorld";
import { aiOnAtom } from "@/atoms/settings";
import { CommandBar } from "@/components/Director/CommandBar";
import {
  directorAtom,
  forgetDirector,
} from "@/components/Director/useDirector";
import { server } from "@/mocks/server";
import { reportOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { waitingAtom } from "@/Utils/request/waiting";
import type { World } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: { world: null as World | null },
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => state.world }));
vi.mock("@/ai/director", () => ({ askDirector: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as string}</a>
  ),
  useNavigate: () => vi.fn(),
}));

const store = getDefaultStore();
const ask = vi.mocked(askDirector);

const done: Outcome = {
  type: "done",
  reply: "",
  mission_id: null,
  batch: null,
};

function renderBar() {
  return render(
    <QueryClientProvider client={queryClient}>
      <CommandBar />
    </QueryClientProvider>,
  );
}

const field = () => screen.getByRole("textbox", { name: "Tell me what to do" });

beforeEach(() => {
  forgetDirector();
  queryClient.removeQueries({ queryKey: ["ai-status"] });
  store.set(aiOnAtom, true);
  state.world = worldOf({
    missions: [mission(1, { title: "Catch the ferry" })],
  });
  ask.mockResolvedValue(done);
});

afterEach(() => {
  reportOnline(true);
  store.set(waitingAtom, (waiting) => ({ ...waiting, count: 0 }));
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
});

describe("the bar", () => {
  it("clears only the words that were sent, when the answer comes", async () => {
    let finish: (value: Outcome) => void = () => undefined;
    ask.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    renderBar();
    fireEvent.change(field(), { target: { value: "Post the parcel" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.change(field(), { target: { value: "Water the garden" } });
    await act(async () => {
      finish(done);
    });
    expect(field()).toHaveValue("Water the garden");
  });

  it("keeps the suggestions while focus moves inside the bar", () => {
    renderBar();
    fireEvent.focus(field());
    const suggestion = screen.getByRole("button", {
      name: "I have an hour free. What now?",
    });
    expect(suggestion).toBeInTheDocument();
    fireEvent.blur(field(), { relatedTarget: suggestion });
    expect(
      screen.getByRole("button", { name: "I have an hour free. What now?" }),
    ).toBeInTheDocument();
    fireEvent.blur(suggestion, { relatedTarget: document.body });
    expect(
      screen.queryByRole("button", { name: "I have an hour free. What now?" }),
    ).toBeNull();
  });

  it.each([
    [
      "on a phone the focus goes to the microphone, which opens no keyboard",
      false,
    ],
    ["on a wide screen the focus is in the field", true],
  ])("after an answer or X, %s", async (_, wide) => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (media) =>
        ({
          matches: wide,
          media,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const target = () =>
      wide ? field() : screen.getByRole("button", { name: "Talk to Blip" });
    store.set(directorAtom, {
      phase: "question",
      text: "",
      earlier: [],
      line: "Where?",
      answers: [{ label: "Dock", tap: { type: "say", text: "Dock" } }],
    });
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Dock" }));
    await waitFor(() => expect(target()).toHaveFocus());

    store.set(directorAtom, {
      phase: "question",
      text: "",
      earlier: [],
      line: "Where?",
      answers: [{ label: "Dock", tap: { type: "say", text: "Dock" } }],
    });
    cleanup();
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(target()).toHaveFocus();
  });

  it("the answers and Send are disabled while Blip thinks", () => {
    store.set(directorAtom, {
      phase: "thinking",
      text: "Dock",
      earlier: [],
      line: null,
      answers: [{ label: "Dock", tap: { type: "say", text: "Dock" } }],
    });
    renderBar();
    expect(screen.getByRole("button", { name: "Dock" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it.each([
    ["the status says off", "off", "Blip's AI is off. Add missions by form."],
    [
      "the status says the limit is reached",
      "limit_reached",
      "This month's AI budget is used up. It resets on 1 January.",
    ],
  ])("%s: the field is disabled and says why", async (_, status, line) => {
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
    );
    renderBar();
    expect(await screen.findByText(line, { exact: false })).toBeInTheDocument();
    expect(field()).toBeDisabled();
    expect(screen.getByRole("link", { name: "Add by form" })).toHaveAttribute(
      "href",
      "/missions/new",
    );
  });

  it("offline says so, and the field is disabled", () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    reportOnline(false);
    renderBar();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Offline. Blip can't answer now.",
    );
    expect(field()).toBeDisabled();
    // The form still works: what it saves is sent later.
    expect(screen.getByRole("link", { name: "Add by form" })).toBeVisible();
  });

  it("says how many changes wait, with and without a connection", () => {
    const { discard } = store.get(waitingAtom);
    store.set(waitingAtom, { count: 1, discard });
    renderBar();
    expect(screen.getByRole("status")).toHaveTextContent(
      /^1 change will be sent\.$/,
    );
    act(() => {
      reportOnline(false);
      store.set(waitingAtom, { count: 2, discard });
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Blip can't answer now. 2 changes will be sent.",
    );
  });

  it("server unreachable says so, and the field is disabled", () => {
    reportOnline(false);
    renderBar();
    expect(screen.getByRole("status")).toHaveTextContent("Can't reach Blip.");
    expect(field()).toBeDisabled();
  });
});
