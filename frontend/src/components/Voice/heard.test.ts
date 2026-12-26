import { isLatin } from "@/components/Voice/heard";
import { expect, it } from "vitest";

it.each([
  "Post the parcel tomorrow after 4:30",
  "Café, São Paulo. Straße!",
  "Cafe\u0301", // The accent is a character of its own.
  "",
  "…",
])("%j may be shown", (words) => expect(isLatin(words)).toBe(true));

it.each([
  "നാളെ നാലിന് ശേഷം",
  "Post the പാഴ്സൽ tomorrow",
  "\u0D3E", // Only a vowel sign.
  "൪", // Only a digit.
  "नमस्ते",
  "Почта",
])("%j may not", (words) => expect(isLatin(words)).toBe(false));
