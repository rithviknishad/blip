import type { Page } from "@playwright/test";

/** Everything that stands over the map, by the element that can be seen. */
const PARTS = {
  objective: ".top .objective",
  "list button": ".top > a.ib",
  day: ".top .today",
  board: ".board",
  "map buttons": ".side",
  filter: ".bottom .legend",
  /** About areas, about the connection, or about the AI. */
  line: ".bottom > section:not(.voice) .glass:not(.legend, .bar, .tries *)",
  answers: ".bottom .tries",
  bar: ".bottom .bar",
  voice: ".bottom .voice",
  card: ".card",
  sheet: ".sheet",
  notice: "[data-sonner-toast]",
  arrow: ".edge",
} as const;

/** What stands on purpose over the others, and takes their taps with it. */
const OVER = [".sheet"];

/**
 * The parts that cover each other now, such as "notice over pill". What can't be
 * seen covers nothing: hidden, faded out, or behind the sheet of a phone.
 */
export const covering = (page: Page) =>
  page.evaluate(
    ([parts, over]) => {
      const seen = (element: Element) => {
        for (let at: Element | null = element; at; at = at.parentElement)
          if (Number(getComputedStyle(at).opacity) < 0.02) return false;
        return element.checkVisibility({ visibilityProperty: true });
      };
      const boxes = Object.entries(parts).flatMap(([name, selector]) =>
        [...document.querySelectorAll(selector)]
          .filter(seen)
          .map((element) => ({
            name,
            element,
            box: element.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.width > 0 && box.height > 0),
      );
      const isUnder = ({ element, box }: (typeof boxes)[number]) =>
        over.some((selector) => {
          const top = document.querySelector(selector);
          if (!top || top === element || top.contains(element)) return false;
          const {
            left,
            right,
            top: from,
            bottom,
          } = top.getBoundingClientRect();
          return (
            box.left >= left &&
            box.right <= right &&
            box.top >= from &&
            box.bottom <= bottom
          );
        });
      const shown = boxes.filter((one) => !isUnder(one));
      const found: string[] = [];
      shown.forEach((a, index) => {
        const { width, height } =
          document.documentElement.getBoundingClientRect();
        const { left, top, right, bottom } = a.box;
        if (left < -1 || top < -1 || right > width + 1 || bottom > height + 1)
          found.push(`${a.name} is cut off`);
        for (const b of shown.slice(index + 1)) {
          if (a.element.contains(b.element) || b.element.contains(a.element))
            continue;
          const across =
            Math.min(a.box.right, b.box.right) -
            Math.max(a.box.left, b.box.left);
          const down =
            Math.min(a.box.bottom, b.box.bottom) -
            Math.max(a.box.top, b.box.top);
          if (across > 1 && down > 1)
            found.push(
              `${a.name} and ${b.name}: ${Math.round(across)} x ${Math.round(down)}`,
            );
        }
      });
      return found;
    },
    [PARTS, OVER] as const,
  );
