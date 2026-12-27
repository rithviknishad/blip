import { AppSounds } from "@/sound/AppSounds";
import { play } from "@/sound/play";
import { act, render } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/sound/play", () => ({
  play: vi.fn(),
  startSounds: () => () => undefined,
}));

/** Notices arrive a moment after they are asked for. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(20));

beforeEach(() => void vi.useFakeTimers());

it("what went wrong is heard once with its notice, and nothing else is", async () => {
  render(<AppSounds />);
  toast("Post the parcel saved");
  await settle();
  expect(play).not.toHaveBeenCalled();

  toast.error("That didn't go through.", { id: "one" });
  await settle();
  expect(play).toHaveBeenCalledExactlyOnceWith("wrong");

  // Another one over it, which goes away again.
  toast("Undone", { id: "two" });
  await settle();
  toast.dismiss("two");
  await settle();
  // And the same one with other words.
  toast.error("2 changes didn't go through.", { id: "one" });
  await settle();
  expect(play).toHaveBeenCalledOnce();

  toast.error("That didn't work.", { id: "three" });
  await settle();
  expect(play).toHaveBeenCalledTimes(2);
});
