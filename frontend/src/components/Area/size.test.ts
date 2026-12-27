import { sizeText } from "@/components/Area/size";
import { expect, it } from "vitest";

it.each([
  [0, "0 MB"],
  [21_000, "0.1 MB"],
  [6_075_293, "6.1 MB"],
  [9_960_000, "10 MB"],
  [60_190_697, "60 MB"],
])("writes %i bytes as %s", (bytes, text) => {
  expect(sizeText(bytes)).toBe(text);
});
