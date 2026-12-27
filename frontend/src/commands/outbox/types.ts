/**
 * Every write leaves the app through an Outbox. `passThroughOutbox` is the way
 * out. `withQueue` stands in front of it, and keeps what cannot leave yet.
 */

/**
 * One request, ready to send. Plain JSON, so it can be stored and sent again.
 * Its `Blip-Command-Id` header makes a second delivery harmless.
 */
export interface OutgoingWrite {
  command_id: string;
  method: "POST" | "PATCH" | "DELETE";
  /** With `{placeholders}`, as in the API objects. */
  path: string;
  /**
   * An undo may name the command that it takes back instead of its event. The
   * event gets its ID from the server, so the device may not know it.
   */
  pathParams?: Record<string, string>;
  body?: unknown;
  headers: Record<string, string>;
}

export interface Outbox {
  /**
   * Delivers one write and returns the server's answer. The lists in the query
   * cache then have the change, or are loaded again when asked for. Throws an `HTTPError`
   * when the server refuses it, and a `NetworkError` when it cannot be reached.
   */
  send<TResponse>(write: OutgoingWrite): Promise<TResponse>;
  /** Writes that are kept and not delivered yet, oldest first. */
  pending(): readonly OutgoingWrite[];
  /** Calls back when `pending()` changes. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}
