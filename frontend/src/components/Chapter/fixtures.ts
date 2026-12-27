/** The sample world on the morning of the festival. Invented, as all of it. */
import { sampleWorldAt } from "@/ai/testWorld";

export const testWorldWithChapter = (at = "2026-12-28T10:30") =>
  sampleWorldAt(at, undefined, { withChapter: true });
