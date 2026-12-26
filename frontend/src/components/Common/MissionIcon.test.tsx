import { MissionIcon } from "@/components/Common/MissionIcon";
import { MISSION_STATUSES } from "@/engine/types";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

it.each(MISSION_STATUSES)("draws a mission that is %s", (status) => {
  const { container } = render(
    <MissionIcon kind="main" status={status} title="Catch the ferry" />,
  );
  expect(container.querySelector("svg text")).toHaveTextContent("C");
  expect(container.firstElementChild).toHaveAttribute("aria-hidden");
  expect(container.querySelector("svg")).not.toHaveAttribute("aria-label");
});

it("draws any first letter as text", () => {
  const { container } = render(<MissionIcon kind="chore" title="<b>" />);
  expect(container.querySelector("svg text")).toHaveTextContent("<");
});
