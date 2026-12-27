import { mapInsetsAtom } from "@/atoms/map";
import { FakeVoice, type Cue } from "@/components/Voice/FakeVoice";
import type { VoiceEvent, VoiceState } from "@/components/Voice/state";
import { VoiceOverlay } from "@/components/Voice/VoiceOverlay";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

const LINE = "Ferry's at 6:40. Make it, and the stall unlocks.";
const say = (text: string) => ({
  label: text,
  tap: { type: "say", text } as const,
});
const yes = { ...say("Yes, delete"), tone: "danger" } as const;

function show(state: VoiceState) {
  const on = {
    onSendNow: vi.fn(),
    onStop: vi.fn(),
    onAnswer: vi.fn(),
    onRetry: vi.fn(),
    onTypeInstead: vi.fn(),
    onInterrupt: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(<VoiceOverlay state={state} {...on} />);
  return { ...view, on };
}
const panel = () => screen.getByRole("region", { name: "Talk to Blip" });
const button = (name: string) => screen.getByRole("button", { name });
const buttons = () =>
  within(panel())
    .getAllByRole("button")
    .map((item) => item.getAttribute("aria-label") ?? item.textContent);
const tap = (name: string) => fireEvent.click(button(name));

describe("each state", () => {
  it("closed shows nothing", () => {
    expect(show({ type: "closed" }).container).toBeEmptyDOMElement();
  });

  it("listening shows my words, the level and the two buttons", () => {
    const { container, on } = show({
      type: "listening",
      words: "Post the parcel",
      level: 0.7,
    });
    const words = screen.getByText("Post the parcel").parentElement;
    expect(words).toHaveAttribute("aria-live", "off");
    const wave = container.querySelector<HTMLElement>(".wave");
    expect(wave?.children).toHaveLength(7);
    expect(wave?.style.getPropertyValue("--level")).toBe("0.7");
    expect(buttons()).toEqual(["Stop", "That's it"]);
    tap("That's it");
    expect(on.onSendNow).toHaveBeenCalledOnce();
    tap("Stop");
    expect(on.onStop).toHaveBeenCalledOnce();
  });

  it.each(["", " "])("listening to %j has nothing to send yet", (words) => {
    show({ type: "listening", words, level: 0 });
    expect(panel()).toHaveTextContent("Listening");
    expect(buttons()).toEqual(["Stop"]);
  });

  it("thinking keeps my words, and can be closed", () => {
    const { on } = show({ type: "thinking", words: "Post the parcel" });
    expect(panel()).toHaveTextContent("Post the parcelThinking");
    expect(buttons()).toEqual(["Close"]);
    tap("Close");
    expect(on.onClose).toHaveBeenCalledOnce();
  });

  it("answer reads out what Blip says", () => {
    show({ type: "answer", line: "On the map." });
    expect(screen.getByText("On the map.").parentElement).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(buttons()).toEqual(["Close"]);
  });

  it("question gives the answer that was tapped", () => {
    const { container, on } = show({
      type: "question",
      line: 'Delete "Post the parcel"?',
      answers: [yes, say("No")],
    });
    expect(panel()).toHaveTextContent('Delete "Post the parcel"?');
    expect(button("Yes, delete")).toHaveClass("danger");
    tap("Yes, delete");
    expect(on.onAnswer).toHaveBeenCalledExactlyOnceWith(yes);
    expect(container.querySelector(".strip")).toBeNull();
  });

  it("question with many answers has them in one row", () => {
    show({
      type: "question",
      line: "Where?",
      answers: ["Garden", "Gallery", "Drop a pin"].map(say),
    });
    const group = screen.getByRole("group", { name: "Answers" });
    expect(group).toHaveClass("strip");
    expect(within(group).getAllByRole("button")).toHaveLength(3);
  });

  it("question without answers waits for my voice", () => {
    show({ type: "question", line: "Where?", answers: [] });
    expect(buttons()).toEqual(["Close"]);
  });

  it("speaking is interrupted by a tap", () => {
    const { on } = show({ type: "speaking", line: LINE });
    expect(panel()).toHaveTextContent(LINE);
    // One button, which covers the whole panel.
    expect(buttons()).toEqual(["Blip is talking. Tap to interrupt."]);
    expect(screen.getByRole("button")).toHaveClass("tap-anywhere");
    tap("Blip is talking. Tap to interrupt.");
    expect(on.onInterrupt).toHaveBeenCalledOnce();
  });

  it.each<[string, VoiceState, string, string[]]>([
    [
      "silent",
      { type: "silent" },
      "I didn't hear anything.",
      ["Close", "Try again", "Type instead"],
    ],
    [
      "error",
      { type: "error", code: "provider" },
      "Voice dropped out. Try again, or type it.",
      ["Close", "Try again", "Type instead"],
    ],
    [
      "no permission",
      { type: "error", code: "permission_denied" },
      "Blip can't use the microphone. Turn it on for this app in your device settings, or type instead.",
      ["Close", "Type instead"],
    ],
    [
      "offline",
      { type: "offline" },
      "Voice needs a connection. Typing works when you're back online.",
      ["Close", "Type instead"],
    ],
  ])("%s says so and offers to type", (_, state, words, names) => {
    const { on } = show(state);
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(buttons()).toEqual(names);
    tap("Type instead");
    expect(on.onTypeInstead).toHaveBeenCalledOnce();
    if (!names.includes("Try again")) return;
    tap("Try again");
    expect(on.onRetry).toHaveBeenCalledOnce();
  });
});

/** A sentence in Malayalam, as it comes in, and one that is mixed. */
const MALAYALAM = ["നാളെ", "നാളെ നാലിന്", "Post the പാഴ്സൽ നാളെ"];

it("words in another script are never in the document", () => {
  vi.useFakeTimers();
  const cues: Cue[] = [
    { type: "open" } as const,
    ...MALAYALAM.map((words) => ({ type: "partial", words }) as const),
    { type: "final", words: MALAYALAM[0]! } as const,
  ].map((event, index) => ({ at: index * 100, event }));
  const seen: string[] = [];
  render(<FakeVoice cues={cues} onState={({ type }) => seen.push(type)} />);
  for (let at = 0; at < cues.length; at++) {
    act(() => void vi.advanceTimersByTime(100));
    expect(document.documentElement.outerHTML).not.toMatch(
      /\p{Script=Malayalam}/u,
    );
  }
  expect(seen.at(-1)).toBe("thinking");
  expect(panel()).toHaveTextContent("I hear you. I'll put it in English.");
});

describe("the focus and the keys", () => {
  /** The bar as it is, with a microphone that opens the panel. */
  function Bar({ events }: { events: VoiceEvent[] }) {
    const [cues, setCues] = useState<Cue[]>([]);
    return (
      <div className="bottom">
        <div className="bar">
          <input aria-label="Tell me what to do" />
          <button
            type="button"
            className="mic"
            onClick={() => setCues(events.map((event) => ({ at: 0, event })))}
          >
            Talk
          </button>
        </div>
        <FakeVoice cues={cues} />
      </div>
    );
  }
  async function open(...events: VoiceEvent[]) {
    render(<Bar events={[{ type: "open" }, ...events]} />);
    button("Talk").focus();
    tap("Talk");
    await waitFor(() => expect(panel()).toHaveFocus());
  }

  it("goes into the panel, and back to the microphone", async () => {
    await open({ type: "partial", words: "Post the parcel" });
    tap("Stop");
    await waitFor(() => expect(button("Talk")).toHaveFocus());
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("goes to the microphone also when a browser did not focus it", async () => {
    render(<Bar events={[{ type: "open" }]} />);
    tap("Talk");
    await waitFor(() => expect(panel()).toHaveFocus());
    tap("Stop");
    await waitFor(() => expect(button("Talk")).toHaveFocus());
  });

  it("stays in the panel when a tapped button goes away", async () => {
    await open({ type: "partial", words: "Post the parcel" });
    button("That's it").focus();
    tap("That's it");
    await waitFor(() => expect(panel()).toHaveFocus());
    expect(panel()).toHaveTextContent("Thinking");
  });

  it("goes to the field when I want to type", async () => {
    await open({ type: "failed", code: "provider" });
    await waitFor(() => expect(button("Type instead")).toBeInTheDocument());
    button("Type instead").focus();
    tap("Type instead");
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
  });

  it("Escape closes the panel, and nothing behind it", async () => {
    const behind = vi.fn();
    const onKey = (event: KeyboardEvent) =>
      event.defaultPrevented || behind(event.key);
    document.addEventListener("keydown", onKey);
    await open({ type: "partial", words: "Post the parcel" });
    fireEvent.keyDown(panel(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
    expect(behind).not.toHaveBeenCalled();
    // The next one is for whatever is open then.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(behind).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", onKey);
  });

  it("Escape in a question of another part is not for the panel", () => {
    const { on } = show({ type: "answer", line: "On the map." });
    const other = document.body.appendChild(document.createElement("button"));
    other.focus();
    fireEvent.keyDown(other, { key: "Escape" });
    expect(on.onClose).not.toHaveBeenCalled();
    other.remove();
  });
});

it("tells the map on a phone what it covers, until it closes", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        matches: false,
        media,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  let measure = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        measure = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const bottom = document.body.appendChild(document.createElement("div"));
  bottom.className = "bottom";
  // Its top edge is 142 pixels above the bottom of the screen.
  vi.spyOn(bottom, "getBoundingClientRect").mockReturnValue({
    top: window.innerHeight - 142,
  } as DOMRect);
  const insets = () => getDefaultStore().get(mapInsetsAtom).bottom;
  const { unmount } = render(
    <FakeVoice cues={[{ at: 0, event: { type: "open" } }]} />,
    { container: bottom },
  );
  await waitFor(() => panel());
  act(measure);
  expect(insets()).toBe(142);
  unmount();
  expect(insets()).toBe(0);
  vi.unstubAllGlobals();
  bottom.remove();
});
