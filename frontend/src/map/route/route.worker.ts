/// <reference lib="webworker" />
/**
 * Finds a way beside the page, so that the map never waits for it. One of these is
 * started for each search, and everything that it has read goes away with it.
 */
import { searcher, type Message } from "@/map/route/searcher";

declare const self: DedicatedWorkerGlobalScope;

const take = searcher();

self.onmessage = ({ data }: MessageEvent<Message>) => {
  const answer = take(data);
  if (answer !== undefined)
    self.postMessage(answer, answer ? [answer.buffer] : []);
};
