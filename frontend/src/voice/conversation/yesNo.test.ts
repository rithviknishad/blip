import { inTwo } from "@/voice/conversation/mouth";
import { plain, yesOrNo } from "@/voice/conversation/yesNo";
import { describe, expect, it } from "vitest";

describe("yesOrNo", () => {
  it.each(["Yes", " yes. ", "YES!", "Yes, delete it.", "അതെ.", "Okay"])(
    "%j is a yes",
    (words) => expect(yesOrNo(words)).toBe(true),
  );
  it.each(["No", "No, thanks.", "Don’t.", "Keep it", "വേണ്ട."])(
    "%j is a no",
    (words) => expect(yesOrNo(words)).toBe(false),
  );
  it.each(["", "...", "yes but no", "yesterday", "no idea", "delete"])(
    "%j is neither",
    (words) => expect(yesOrNo(words)).toBeNull(),
  );
});

it("plain() keeps Malayalam words whole", () => {
  // With and without the invisible sign that some keyboards add.
  expect(plain("ക്യാൻസൽ\u200c!")).toBe(plain("ക്യാൻസൽ"));
  expect(plain("Friday’s ferry, 7:15")).toBe("friday's ferry 7 15");
});

describe("inTwo", () => {
  it.each([
    ["On the map.", ["On the map."]],
    [
      "Parcel after 4 PM. Friday's ferry is at 7:15 AM. Go.",
      ["Parcel after 4 PM.", "Friday's ferry is at 7:15 AM. Go."],
    ],
    ["Meet at St. Mary at 7.30", ["Meet at St. Mary at 7.30"]],
    ["Delete it? 3 missions use it.", ["Delete it?", "3 missions use it."]],
  ])("%j", (line, parts) => expect(inTwo(line)).toEqual(parts));

  it("stays below what the route takes", () => {
    const parts = inTwo(`${"a".repeat(500)}. ${"b ".repeat(300)}`);
    expect(parts.map((part) => part.length)).toEqual([400, 400]);
  });
});
