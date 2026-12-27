import { SettingsSheet } from "@/components/Settings/SettingsSheet";
import { Toaster } from "@/components/ui/sonner";
import {
  NOWHERE,
  spotsNear,
  squareKilometres,
  visit,
} from "@/map/visited/cells";
import { memory, memoryAtom } from "@/map/visited/memory";
import * as storage from "@/map/visited/storage";
import { VisitedSheet } from "@/map/visited/VisitedSheet";
import { queryClient } from "@/Utils/request/queryClient";
import { isSignedIn, startSession } from "@/Utils/request/session";
import sampleWorld from "@contracts/sample-world.json";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FeatureCollection } from "geojson";
import { getDefaultStore } from "jotai";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/map/visited/storage", async () => {
  const { fakeDevice } = await import("@/map/visited/fakeDevice");
  const { device, openTab } = fakeDevice();
  return { createStore: openTab, device };
});
const { device } = storage as unknown as {
  device: {
    saved: ReadonlyMap<string, Uint8Array>;
    recording: boolean;
    broken: boolean;
  };
};
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => () => Promise.resolve(),
  Link: ({
    to,
    children,
    ...props
  }: { to: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const store = getDefaultStore();
const VISITED = visit(NOWHERE, sampleWorld.places.flatMap(spotsNear)).visited;
let close = () => {};

async function open(page: React.ReactNode, visited = VISITED) {
  device.saved = visited;
  close = memory.open();
  render(
    <QueryClientProvider client={queryClient}>
      {page}
      <Toaster />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(store.get(memoryAtom)).not.toBeNull());
}
const size = squareKilometres(VISITED).toFixed(1);
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  device.recording = true;
  device.broken = false;
  startSession({
    access: `mock-access.${Date.now() + 3_600_000}.a`,
    refresh: "mock-refresh.a",
  });
});
afterEach(() => {
  act(() => {
    toast.dismiss();
    close();
  });
  vi.unstubAllGlobals();
});

describe("the page", () => {
  it("says how much it is, and that there is nothing yet", async () => {
    await open(<VisitedSheet />);
    expect(screen.getByRole("status")).toHaveTextContent(
      `${size} km² discovered`,
    );
    act(() =>
      store.set(memoryAtom, (now) => now && { ...now, visited: NOWHERE }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Nothing discovered yet",
    );
    expect(button("Save as a file")).toBeDisabled();
    expect(button("Delete")).toBeDisabled();
  });

  it("stops and goes on with a switch, which is kept", async () => {
    await open(<VisitedSheet />);
    const record = screen.getByRole("switch", { name: "Remember where I go" });
    expect(record).toBeChecked();
    await userEvent.click(record);
    expect(record).not.toBeChecked();
    await waitFor(() => expect(device.recording).toBe(false));
    await userEvent.click(record);
    await waitFor(() => expect(device.recording).toBe(true));
  });

  it("hands over a GeoJSON file with every cell", async () => {
    const made: Blob[] = [];
    const saved: string[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => `blob:${made.push(blob)}`,
        revokeObjectURL: () => {},
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(`${this.download} ${this.href}`);
    });
    await open(<VisitedSheet />);
    await userEvent.click(button("Save as a file"));
    expect(saved).toEqual(["blip-discovered.geojson blob:1"]);
    expect(made[0]!.type).toBe("application/geo+json");
    const file = JSON.parse(await made[0]!.text()) as FeatureCollection;
    const cells = [...VISITED.values()].flatMap((all) => [...all]);
    expect(file.features).toHaveLength(cells.filter(Boolean).length);
  });

  it("deletes after a yes only", async () => {
    await open(<VisitedSheet />);
    await userEvent.click(button("Delete"));
    await userEvent.click(button("Keep it"));
    expect(device.saved).toBe(VISITED);
    await userEvent.click(button("Delete"));
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("You can't undo this.");
    await userEvent.click(
      within(question).getByRole("button", { name: "Delete it" }),
    );
    await waitFor(() => expect(device.saved.size).toBe(0));
    expect(
      await screen.findByText("Where you've been is deleted"),
    ).toBeVisible();
    expect(screen.getByText("Nothing discovered yet")).toBeInTheDocument();
  });

  it("says when deleting failed, and when this device keeps nothing", async () => {
    await open(<VisitedSheet />);
    device.broken = true;
    await userEvent.click(button("Delete"));
    await userEvent.click(
      await screen.findByRole("button", { name: "Delete it" }),
    );
    expect(
      await screen.findByText("That didn't work. Try again."),
    ).toBeVisible();
    expect(screen.getByText(`${size} km² discovered`)).toBeInTheDocument();
    act(() => close());
    act(() => void (close = memory.open()));
    expect(
      await screen.findByText(
        "This device can't keep it. Nothing is remembered.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("switch")).toHaveAttribute("aria-disabled", "true");
  });
});

describe("in the settings", () => {
  it("is a row with the size", async () => {
    await open(<SettingsSheet />);
    const row = screen.getByRole("link", { name: /^Where you've been/ });
    expect(row).toHaveTextContent(`${size} km² discovered`);
    expect(row).toHaveAttribute("href", "/settings/visited");
  });

  const askSignOut = async () => {
    await userEvent.click(screen.getByRole("button", { name: /^Sign out/ }));
    return within(await screen.findByRole("alertdialog"));
  };

  it("stays after a sign-out", async () => {
    await open(<SettingsSheet />);
    const question = await askSignOut();
    expect(question.getByRole("switch")).not.toBeChecked();
    await userEvent.click(question.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(isSignedIn()).toBe(false));
    act(() => close());
    await waitFor(() => expect(store.get(memoryAtom)).toBeNull());
    expect(device.saved).toBe(VISITED);
  });

  it("goes with a sign-out when I say so", async () => {
    await open(<SettingsSheet />);
    const question = await askSignOut();
    await userEvent.click(
      question.getByRole("switch", { name: "Also delete where I've been" }),
    );
    await userEvent.click(question.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(isSignedIn()).toBe(false));
    expect(device.saved.size).toBe(0);
    expect(store.get(memoryAtom)).toBeNull();
  });

  it("does not sign out when it could not be deleted", async () => {
    await open(<SettingsSheet />);
    const question = await askSignOut();
    await userEvent.click(question.getByRole("switch"));
    device.broken = true;
    await userEvent.click(question.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByText("That didn't work. Try again."),
    ).toBeInTheDocument();
    expect(isSignedIn()).toBe(true);
    expect(device.saved).toBe(VISITED);
  });

  it("does not ask when there is nothing to delete", async () => {
    await open(<SettingsSheet />, NOWHERE);
    const question = await askSignOut();
    expect(question.queryByRole("switch")).toBeNull();
  });
});
