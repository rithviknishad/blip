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
    onSend: vi.fn(),
    onCancel: vi.fn(),
    onAnswer: vi.fn(),
    onRetry: vi.fn(),
    onTypeInstead: vi.fn(),
    onInterrupt: vi.fn(),
    onClose: vi.fn(),
  };
  const mic = {
    onPointerDown: vi.fn(),
    onClick: vi.fn(),
    onContextMenu: vi.fn(),
  };
  const view = render(<VoiceOverlay state={state} mic={mic} {...on} />);
  return { ...view, on, mic };
}
const panel = () => screen.getByRole("region", { name: "Talk to Blip" });
const button = (name: string) => screen.getByRole("button", { name });
const buttons = () =>
  within(panel())
    .getAllByRole("button")
    .map((item) => item.getAttribute("aria-label") ?? item.textContent);
const tap = (name: string) => fireEvent.click(button(name));
const listening = (patch: object = {}): VoiceState => ({
  type: "listening",
  words: "Post the parcel",
  level: 0.7,
  grip: "hold",
  on: true,
  full: false,
  ...patch,
});
const MIC = "Talk to Blip";

describe("each state", () => {
  it("closed shows nothing", () => {
    expect(show({ type: "closed" }).container).toBeEmptyDOMElement();
  });

  it("held: my words, how it ends, and the microphone under my finger", () => {
    const { container } = show(listening());
    const words = screen.getByText("Post the parcel").parentElement;
    expect(words).toHaveAttribute("aria-live", "off");
    expect(panel()).toHaveTextContent("Post the parcelLet go to send");
    // Nothing else to tap: the finger is on it.
    expect(buttons()).toEqual([MIC]);
    expect(button(MIC)).toHaveClass("held");
    expect(button(MIC).style.getPropertyValue("--level")).toBe("0.7");
    expect(container.querySelector(".up")).toBeInTheDocument();
  });

  it("slid away: letting go throws it away", () => {
    const { container } = show(listening({ grip: "drop" }));
    expect(panel()).toHaveTextContent("Let go to throw it away");
    expect(container.querySelector(".away")).toHaveClass("now");
    expect(container.querySelector(".up")).toBeNull();
  });

  it("hands-free: a bin and Send, also before the first word", () => {
    const { container, on } = show(listening({ grip: "free", words: "" }));
    expect(panel()).toHaveTextContent("ListeningTap the arrow to send");
    const wave = container.querySelector<HTMLElement>(".wave");
    expect(wave?.children).toHaveLength(7);
    expect(wave?.style.getPropertyValue("--level")).toBe("0.7");
    expect(buttons()).toEqual(["Throw away", "Send"]);
    tap("Send");
    expect(on.onSend).toHaveBeenCalledOnce();
    tap("Throw away");
    expect(on.onCancel).toHaveBeenCalledOnce();
  });

  it("says when the microphone is not on yet", () => {
    show(listening({ on: false, words: "" }));
    expect(panel()).toHaveTextContent("One moment");
    expect(button(MIC)).not.toHaveAttribute("data-on");
  });

  it("full: it waits for me", () => {
    show(listening({ grip: "free", full: true }));
    expect(panel()).toHaveTextContent(
      "Post the parcelThat's as long as I can listen. Send it, or throw it away.",
    );
    expect(buttons()).toEqual(["Throw away", "Send"]);
  });

  it("the microphone is there to press again, whatever Blip does", () => {
    const { mic } = show({ type: "speaking", line: LINE });
    fireEvent.pointerDown(button(MIC));
    expect(mic.onPointerDown).toHaveBeenCalledOnce();
  });

  it("thinking keeps my words, and can be closed", () => {
    const { on } = show({ type: "thinking", words: "Post the parcel" });
    expect(panel()).toHaveTextContent("Post the parcelThinking");
    expect(buttons()).toEqual(["Close", MIC]);
    tap("Close");
    expect(on.onClose).toHaveBeenCalledOnce();
  });

  it("answer reads out what Blip says", () => {
    show({ type: "answer", line: "On the map." });
    expect(screen.getByText("On the map.").parentElement).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(buttons()).toEqual(["Close", MIC]);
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
    expect(buttons()).toEqual(["Close", MIC]);
  });

  it("speaking is interrupted by a tap", () => {
    const { on } = show({ type: "speaking", line: LINE });
    expect(panel()).toHaveTextContent(LINE);
    // One button, which covers the whole panel but the microphone.
    expect(buttons()).toEqual(["Blip is talking. Tap to stop.", MIC]);
    expect(button("Blip is talking. Tap to stop.")).toHaveClass("tap-anywhere");
    tap("Blip is talking. Tap to stop.");
    expect(on.onInterrupt).toHaveBeenCalledOnce();
  });

  it.each<[string, VoiceState, string, string[]]>([
    [
      "silent",
      { type: "silent", early: false },
      "I didn't hear anything.",
      ["Close", MIC],
    ],
    [
      "silent, let go too soon",
      { type: "silent", early: true },
      "Hold the microphone while you talk. Or tap it once, and tap again to send.",
      ["Close", MIC],
    ],
    [
      "error",
      { type: "error", code: "provider" },
      "Voice dropped out. Try again, or type it.",
      ["Close", MIC, "Try again", "Type instead"],
    ],
    [
      "no permission",
      { type: "error", code: "permission_denied" },
      "Blip can't use the microphone. Turn it on for this app in your device settings, or type instead.",
      ["Close", MIC, "Type instead"],
    ],
    [
      "offline",
      { type: "offline" },
      "Voice needs a connection. Typing works when you're back online.",
      ["Close", MIC, "Type instead"],
    ],
  ])("%s says so", (_, state, words, names) => {
    const { on } = show(state);
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(buttons()).toEqual(names);
    if (!names.includes("Type instead")) return;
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
    { type: "open", grip: "hold" } as const,
    ...MALAYALAM.map((words) => ({ type: "partial", words }) as const),
    { type: "sent", words: MALAYALAM[0]! } as const,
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
    render(<Bar events={[{ type: "open", grip: "hold" }, ...events]} />);
    button("Talk").focus();
    tap("Talk");
    await waitFor(() => expect(panel()).toHaveFocus());
  }

  it("goes into the panel, and back to the microphone", async () => {
    await open({ type: "sent", words: "Post the parcel" });
    tap("Close");
    await waitFor(() => expect(button("Talk")).toHaveFocus());
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("goes to the microphone also when a browser did not focus it", async () => {
    render(<Bar events={[{ type: "sent", words: "Post the parcel" }]} />);
    tap("Talk");
    await waitFor(() => expect(panel()).toHaveFocus());
    tap("Close");
    await waitFor(() => expect(button("Talk")).toHaveFocus());
  });

  it("goes to Send without the finger, and stays in the panel after it", async () => {
    render(<Bar events={[{ type: "open", grip: "free" }]} />);
    tap("Talk");
    await waitFor(() => expect(button("Send")).toHaveFocus());
    tap("Send");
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
    <FakeVoice cues={[{ at: 0, event: { type: "open", grip: "hold" } }]} />,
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
