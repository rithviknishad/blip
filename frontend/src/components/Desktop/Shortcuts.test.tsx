import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Shortcuts } from "@/components/Desktop/Shortcuts";

/** Plain buttons and fields, as the parts of the screen make them. */
function screen(markup: string) {
  const container = document.createElement("div");
  container.innerHTML = markup;
  document.body.append(container);
  return container;
}

function mounted(markup: string) {
  screen(markup);
  render(<Shortcuts />);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("Shortcuts", () => {
  it("presses the element with the key, and prevents the default", () => {
    const onClick = vi.fn();
    mounted('<button data-key="m">Map</button>');
    document.querySelector("button")!.addEventListener("click", onClick);

    expect(fireEvent.keyDown(document, { key: "m" })).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("presses the last visible element with the key", () => {
    const first = vi.fn();
    const last = vi.fn();
    const hidden = vi.fn();
    mounted(`
      <button data-key="s" id="a">A</button>
      <button data-key="s" id="b">B</button>
      <div hidden><button data-key="s" id="c">C</button></div>
    `);
    document.getElementById("a")!.addEventListener("click", first);
    document.getElementById("b")!.addEventListener("click", last);
    document.getElementById("c")!.addEventListener("click", hidden);

    fireEvent.keyDown(document, { key: "s" });
    expect(first).not.toHaveBeenCalled();
    expect(last).toHaveBeenCalledTimes(1);
    expect(hidden).not.toHaveBeenCalled();
  });

  it("leaves out an element in a box that is not shown", () => {
    const onClick = vi.fn();
    mounted(
      '<div style="display:none"><button data-key="d" id="x">X</button></div>',
    );
    document.getElementById("x")!.addEventListener("click", onClick);

    expect(fireEvent.keyDown(document, { key: "d" })).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("focuses a field with its key", () => {
    mounted('<input data-key="/" aria-label="Bar" />');
    const input = document.querySelector("input")!;

    fireEvent.keyDown(document, { key: "/" });
    expect(document.activeElement).toBe(input);
  });

  it("does nothing with Ctrl, Alt or Meta held, or while a key repeats", () => {
    const onClick = vi.fn();
    mounted('<button data-key="l" id="l">Me</button>');
    document.getElementById("l")!.addEventListener("click", onClick);

    fireEvent.keyDown(document, { key: "l", ctrlKey: true });
    fireEvent.keyDown(document, { key: "l", altKey: true });
    fireEvent.keyDown(document, { key: "l", metaKey: true });
    fireEvent.keyDown(document, { key: "l", repeat: true });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("passes over a button that is disabled", () => {
    const first = vi.fn();
    mounted(`
      <button data-key="s" id="a">A</button>
      <button data-key="s" disabled>B</button>
      <button data-key="d" disabled>C</button>
    `);
    document.getElementById("a")!.addEventListener("click", first);

    expect(fireEvent.keyDown(document, { key: "s" })).toBe(false);
    expect(first).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(document, { key: "d" })).toBe(true);
  });

  it.each([
    '<input id="field" />',
    '<textarea id="field"></textarea>',
    '<select id="field"><option>One</option></select>',
    '<div id="field" contenteditable="true" tabindex="0">Text</div>',
  ])("does nothing while %s has the focus, so the key is typed", (markup) => {
    const onClick = vi.fn();
    mounted(`<button data-key="m" id="m">Map</button>${markup}`);
    document.getElementById("m")!.addEventListener("click", onClick);
    const field = document.getElementById("field")!;
    field.focus();
    expect(document.activeElement).toBe(field);

    expect(fireEvent.keyDown(field, { key: "m" })).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("leaves a field with Escape, and does nothing else in it", () => {
    mounted('<input id="field" />');
    const field = document.getElementById("field") as HTMLInputElement;
    field.focus();

    expect(fireEvent.keyDown(field, { key: "a" })).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(fireEvent.keyDown(field, { key: "Escape" })).toBe(false);
    expect(document.activeElement).not.toBe(field);
  });

  it.each(["dialog", "alertdialog"])(
    "does nothing while a %s is open",
    (role) => {
      const onClick = vi.fn();
      mounted(
        `<button data-key="d" id="d">Done</button><div role="${role}">Open</div>`,
      );
      document.getElementById("d")!.addEventListener("click", onClick);

      expect(fireEvent.keyDown(document, { key: "d" })).toBe(true);
      expect(onClick).not.toHaveBeenCalled();
    },
  );

  it("prevents the default only when something was pressed", () => {
    mounted('<button data-key="m">Map</button>');
    expect(fireEvent.keyDown(document, { key: "q" })).toBe(true);
    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(true);
  });

  it("listens once, and stops when it is unmounted", () => {
    const onClick = vi.fn();
    const { unmount } = render(<Shortcuts />);
    const container = screen('<button data-key="m" id="m">Map</button>');
    document.getElementById("m")!.addEventListener("click", onClick);

    fireEvent.keyDown(document, { key: "m" });
    expect(onClick).toHaveBeenCalledTimes(1);

    unmount();
    fireEvent.keyDown(document, { key: "m" });
    expect(onClick).toHaveBeenCalledTimes(1);
    container.remove();
  });
});
