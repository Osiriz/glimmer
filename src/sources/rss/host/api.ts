/**
 * Client for web feeds (`GET <feed address>`, RSS 2.0, RSS 1.0 or Atom) and the check that
 * decides whether an address the user typed is a usable feed.
 *
 * The network function is injected so the client is unit-tested without a network. The address
 * is the user's own data (it may carry a private token), so every failure is reported as an
 * RssApiError carrying only a kind, an HTTP status and a cause code — never the address or a part of the body.
 */

import { normalizeFeedUrl } from "../model";
import type { RssCheck } from "../model";
import { FeedParseError, parseFeed } from "../feed";
import type { ParsedFeed } from "../feed";
import { BodyTooLargeError, discardBody, networkCause, readBodyBytes } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";
import { decodeXmlBytes } from "../../../sourcekit/xml";

/**
 * Why a feed request failed.
 * - `rate`: HTTP 429
 * - `http`: another HTTP error status
 * - `network`: no (complete) answer: offline, unknown host, timeout
 * - `too-large`: the body is larger than any feed should be
 * - `shape`: an answer that is not a feed
 */
export type RssErrorKind = "rate" | "http" | "network" | "too-large" | "shape";

/** A failed feed request; never contains the address. */
export class RssApiError extends SourceApiError<RssErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: RssErrorKind, status: number, causeCode: string | null = null) {
    super("Feed request", kind, status, causeCode);
    this.name = "RssApiError";
  }
}

const REQUEST_TIMEOUT_MS = 10_000;
/** Feeds are a few dozen to a few hundred KiB; anything far bigger is not a feed. */
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";
const ACCEPT = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5";

/**
 * Fetch and read one feed.
 * @param fetchFn the network function
 * @param url the normalized feed address (never put into an error)
 * @param signal aborts the request (optional); a timeout is always added
 * @returns the parsed feed
 * @throws RssApiError "rate" for 429, "http" for other error statuses, "network" without a
 *   (complete) response, "too-large" for an oversized body, "shape" for a body that is no feed
 */
export async function fetchFeed(fetchFn: FetchLike, url: string, signal?: AbortSignal): Promise<ParsedFeed> {
  let response: FetchResponse;
  try {
    response = await fetchFn(url, {
      // Feeds move (http to https, a feed proxy); no credential goes along, so following is safe.
      redirect: "follow",
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
      headers: { "User-Agent": USER_AGENT, Accept: ACCEPT },
    });
  } catch (error) {
    throw new RssApiError("network", 0, networkCause(error));
  }
  const status = response.status;
  if (status < 200 || status >= 300) await discardBody(response);
  if (status === 429) throw new RssApiError("rate", status);
  if (status < 200 || status >= 300) throw new RssApiError("http", status);
  let bytes: Uint8Array;
  try {
    bytes = await readBodyBytes(response, MAX_BODY_BYTES);
  } catch (error) {
    // Reading can still time out, abort or drop (the signal covers it): a network failure.
    throw error instanceof BodyTooLargeError
      ? new RssApiError("too-large", status)
      : new RssApiError("network", status, networkCause(error));
  }
  try {
    return parseFeed(decodeXmlBytes(bytes, response.headers.get("content-type")));
  } catch (error) {
    // Anything else is a bug in the reader: it must not look like a bad feed in the log.
    if (!(error instanceof FeedParseError)) throw error;
    throw new RssApiError("shape", status, error.kind);
  }
}

/**
 * Check an address the user typed: it must be an http(s) address that answers with a feed.
 * @param fetchFn the network function
 * @param text the address as typed
 * @param onFailure told why the check failed, for the log (never the address)
 * @returns the feed's title and entry count, or the reason the address was refused
 */
export async function checkFeed(
  fetchFn: FetchLike,
  text: string,
  onFailure: (report: string) => void,
): Promise<RssCheck> {
  const url = normalizeFeedUrl(text);
  if (url === null) return { ok: false, reason: "invalid-url" };
  try {
    const feed = await fetchFeed(fetchFn, url);
    return { ok: true, title: feed.title, entries: feed.entries.length };
  } catch (error) {
    onFailure(failureReport(error));
    // A bug in the reader: to the user, the address has no feed that can be read.
    const kind = error instanceof RssApiError ? error.kind : "shape";
    switch (kind) {
      case "network":
        return { ok: false, reason: "unreachable" };
      case "too-large":
        return { ok: false, reason: "too-large" };
      case "shape":
        return { ok: false, reason: "not-feed" };
      case "rate":
      case "http":
        return { ok: false, reason: "http-error" };
    }
  }
}
