import { keptFile } from "@/map/keptFile";
import { FetchSource, type RangeResponse, type Source } from "pmtiles";

const inCharge = () => !!navigator.serviceWorker?.controller;

/**
 * A map file, read from this device when it is kept there whole, and else piece
 * by piece from the server.
 *
 * Its first pieces are not lost to the offline map. At the very first visit the
 * map starts before the service worker is in charge, so those pieces do not
 * reach its cache. They are asked for once more when it is.
 */
export class KeptSource implements Source {
  private readonly url: string;
  private readonly file: FetchSource;
  private missed: string[] = [];
  private whole: Blob | null = null;

  constructor(url: string) {
    this.url = url;
    this.file = new FetchSource(url);
    if (inCharge()) return;
    navigator.serviceWorker?.addEventListener(
      "controllerchange",
      () => {
        for (const range of this.missed.splice(0)) void this.askAgain(range);
      },
      { once: true },
    );
  }

  getKey() {
    return this.file.getKey();
  }

  async getBytes(
    offset: number,
    length: number,
    signal?: AbortSignal,
    etag?: string,
  ): Promise<RangeResponse> {
    const kept = inCharge();
    this.whole ??= await keptFile(this.url);
    if (this.whole)
      return {
        data: await this.whole.slice(offset, offset + length).arrayBuffer(),
      };
    const answer = await this.file.getBytes(offset, length, signal, etag);
    // pmtiles sets this when the file has changed and never takes it back, so
    // every later piece would go past the cache until the app is opened again.
    this.file.mustReload = false;
    if (!kept) {
      // Written as pmtiles writes it: the cache finds a piece by these words.
      const range = `bytes=${offset}-${offset + length - 1}`;
      // The worker may have taken over while this piece was on its way.
      if (inCharge()) void this.askAgain(range);
      else this.missed.push(range);
    }
    return answer;
  }

  /** Without a network nothing is lost: the next visit keeps the piece. */
  private async askAgain(range: string) {
    await fetch(this.url, { headers: { range } }).catch(() => undefined);
  }
}
