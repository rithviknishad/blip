/**
 * Every write leaves the app through an Outbox. Frozen: packet 3D adds one
 * that keeps writes made offline and sends them later, once and in order.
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
  pathParams?: Record<string, string>;
  body?: unknown;
  headers: Record<string, string>;
}

export interface Outbox {
  /**
   * Delivers one write and returns the server's answer. Throws an `HTTPError`
   * when the server refuses it, and a `NetworkError` when it cannot be reached.
   */
  send<TResponse>(write: OutgoingWrite): Promise<TResponse>;
  /** Writes that are kept and not delivered yet, oldest first. */
  pending(): readonly OutgoingWrite[];
  /** Calls back when `pending()` changes. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}
