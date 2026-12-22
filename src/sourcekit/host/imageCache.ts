/**
 * Downloads the images of a card (Steam, Discord) in the main process and hands them
 * to the template as data URLs, so the template page itself needs no network
 * access. A small in-memory cache avoids refetching on every refresh.
 */

import { discardBody, readBodyBytes } from "../../core/http";
import type { FetchLike } from "../../core/http";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 32;
const REQUEST_TIMEOUT_MS = 15_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** Data-URL image cache with a fixed size bound (least recently used entry is evicted first). */
export class ImageCache {
  private readonly fetchFn: FetchLike;
  private readonly isAllowed: (url: string) => boolean;
  private readonly maxEntries: number;
  private readonly entries = new Map<string, string>();
  /** Bumped by clear(), so downloads that started before it do not repopulate the cache. */
  private generation = 0;

  /**
   * @param fetchFn the network function
   * @param isAllowed which image URLs may be fetched (every source names its own CDN)
   * @param maxEntries the most images kept
   */
  constructor(fetchFn: FetchLike, isAllowed: (url: string) => boolean, maxEntries = MAX_CACHE_ENTRIES) {
    this.fetchFn = fetchFn;
    this.isAllowed = isAllowed;
    this.maxEntries = maxEntries;
  }

  /**
   * Fetch an image as a data URL (cached). Never throws: a missing image just
   * leaves a gap in the card.
   * @param url the image URL
   * @param signal aborts the download (service stop)
   * @returns the data URL, or "" when the URL is not allowed or the download failed
   */
  async get(url: string, signal: AbortSignal): Promise<string> {
    if (!url || !this.isAllowed(url)) return "";
    const cached = this.entries.get(url);
    if (cached !== undefined) {
      // Re-insert so the Map's insertion order is the recency order (LRU).
      this.entries.delete(url);
      this.entries.set(url, cached);
      return cached;
    }
    const generation = this.generation;
    try {
      const response = await this.fetchFn(url, {
        // Only the allowed CDN host was checked above: a redirect must not lead anywhere else.
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
      if (!response.ok || !IMAGE_TYPES.has(type)) {
        // The body is not read: release it so the connection is not held until garbage collection.
        await discardBody(response);
        return "";
      }
      const bytes = Buffer.from(await readBodyBytes(response, MAX_IMAGE_BYTES));
      if (bytes.length === 0) return "";
      const dataUrl = `data:${type};base64,${bytes.toString("base64")}`;
      // A stop()/clear() during the download must not refill the cleared cache.
      if (signal.aborted || generation !== this.generation) return dataUrl;
      this.entries.set(url, dataUrl);
      if (this.entries.size > this.maxEntries) {
        const leastRecent = this.entries.keys().next().value!;
        this.entries.delete(leastRecent);
      }
      return dataUrl;
    } catch {
      return "";
    }
  }

  /** Drop all cached images (service stop). */
  clear(): void {
    this.generation += 1;
    this.entries.clear();
  }
}
