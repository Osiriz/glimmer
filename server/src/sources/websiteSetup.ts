/**
 * Setting up the webpage from the configuration page: closing a cookie banner, logging in, scrolling. The container has
 * no screen for a window like the one of the Windows app, so the page shows pictures of the webpage on the display and
 * sends the clicks, the scrolling and the keys back.
 *
 * Whoever is logged in to the configuration page can do this, so a setup is kept small: one at a time, only for the webpage that is on the
 * display (with its address rules), only the inputs of {@link SetupInputSchema}, and it ends by itself. What is entered
 * (a password) is never logged, and neither is the error of an input, which could quote it.
 */

import * as z from "zod";
import type { WebsiteScroll } from "../../../src/shared/settings";

/** The keys that are no text. Escape is missing: it closes the setup on the page. */
export const SETUP_KEYS = [
  "Enter",
  "Tab",
  "Shift+Tab",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ControlOrMeta+A",
] as const;

const OffsetSchema = z.number().int().min(0).max(10_000);
const DistanceSchema = z.number().int().min(-10_000).max(10_000);

/** What can be entered: positions are pixels of the webpage. */
export const SetupInputSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("click"), x: OffsetSchema, y: OffsetSchema }),
  z.strictObject({
    type: z.literal("wheel"),
    x: OffsetSchema,
    y: OffsetSchema,
    dx: DistanceSchema,
    dy: DistanceSchema,
  }),
  z.strictObject({
    type: z.literal("text"),
    text: z
      .string()
      .max(1000)
      .regex(/^\P{Cc}+$/u),
  }),
  z.strictObject({ type: z.literal("key"), key: z.enum(SETUP_KEYS) }),
]);
export type SetupInput = z.infer<typeof SetupInputSchema>;

/** The webpage on the display, as the setup uses it. */
export interface WebsiteRemote {
  /** The page as PNG; null while there is none to show (it is loaded again, or it reached a refused address). */
  picture(): Promise<Uint8Array | null>;
  /** Enter something. */
  input(input: SetupInput): Promise<void>;
  /** Where the page is scrolled to; null when it does not say. */
  scrollPosition(): Promise<WebsiteScroll | null>;
}

/** What is on the display: the webpage, a source that is just being loaded (it may be the webpage), or another source. */
export type RemoteState = WebsiteRemote | "loading" | null;

/** What the setup needs. */
export interface WebsiteSetupOptions {
  readonly remote: () => RemoteState;
  /** Keep the Content Source Switcher from taking the webpage off the display, or let it go on. */
  readonly holdRotation: (held: boolean) => void;
  /** Keep the scroll position (null: unknown) and load the webpage again when it is still on the display. */
  readonly leave: (scroll: WebsiteScroll | null) => Promise<unknown>;
  /** Makes the id of a setup; whoever does not know it cannot take part. */
  readonly newId: () => string;
}

/** A setup ends when nothing was entered for this long. */
export const SETUP_IDLE_MS = 5 * 60_000;

/** A setup ends when its page asked for no picture for this long (it was closed, or the computer sleeps). */
export const SETUP_GONE_MS = 30_000;

/** The longest wait for the webpage: one that hangs must not hold the setup. */
export const SETUP_ANSWER_MS = 5000;

/**
 * Wait for an answer of the webpage, but not for long.
 * @param answer the running call
 * @returns its value; null when it failed or took too long (why is not logged, see above)
 */
async function answerOf<T>(answer: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SETUP_ANSWER_MS);
  });
  try {
    return await Promise.race([answer, timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The one setup that can run. */
export class WebsiteSetup {
  private readonly options: WebsiteSetupOptions;
  /** The id of the running setup; it stays until the webpage is loaded again. */
  private active: string | null = null;
  private ending = false;
  private lastInput = 0;
  /** The number of the last input that was entered, and its end. */
  private entered = 0;
  private entering: Promise<unknown> = Promise.resolve();
  private goneTimer: ReturnType<typeof setTimeout> | undefined;

  /** @param options the webpage and what surrounds it */
  constructor(options: WebsiteSetupOptions) {
    this.options = options;
  }

  /**
   * Begin a setup.
   * @returns its id, or why there is none: somebody else sets the webpage up, or it is not on the display
   */
  open(): { readonly id: string } | "busy" | "notShown" {
    if (this.active !== null) return "busy";
    const remote = this.options.remote();
    if (remote === null || remote === "loading") return "notShown";
    const id = this.options.newId();
    this.active = id;
    this.entered = 0;
    this.lastInput = performance.now();
    this.options.holdRotation(true);
    this.seen();
    return { id };
  }

  /**
   * Look at the webpage.
   * @param id the id of the setup
   * @returns the picture (null while there is none), or "ended" when this setup is over
   */
  async look(id: string): Promise<Uint8Array | null | "ended"> {
    const remote = this.remoteFor(id);
    if (remote === null) return "ended";
    if (performance.now() - this.lastInput >= SETUP_IDLE_MS) {
      void this.end();
      return "ended";
    }
    this.seen();
    return remote === "loading" ? null : answerOf(remote.picture());
  }

  /**
   * Enter something. The page sends an input again when no answer came; it is entered only once.
   * @param id the id of the setup
   * @param number the number of the input, counted up from 1
   * @param input what is entered
   * @returns false when this setup is over
   */
  async input(id: string, number: number, input: SetupInput): Promise<boolean> {
    const remote = this.remoteFor(id);
    if (remote === null) return false;
    this.lastInput = performance.now();
    this.seen();
    if (number > this.entered) {
      this.entered = number;
      if (remote !== "loading") this.entering = answerOf(remote.input(input));
    }
    await this.entering;
    return true;
  }

  /**
   * End the setup: the scroll position is kept and the webpage is loaded again.
   * @param id the id of the setup
   * @returns false when it was over already
   */
  async close(id: string): Promise<boolean> {
    if (this.remoteFor(id) === null) return false;
    await this.end();
    return true;
  }

  /**
   * The webpage for a setup. One whose webpage left the display for another source is over; one whose webpage is loaded
   * again (a change of the settings) goes on.
   * @param id the id of the setup
   * @returns the webpage, null when this setup is over
   */
  private remoteFor(id: string): RemoteState {
    if (this.active !== id || this.ending) return null;
    const remote = this.options.remote();
    if (remote === null) this.release();
    return remote;
  }

  /** The page of the setup is there: wait for its next request. */
  private seen(): void {
    clearTimeout(this.goneTimer);
    this.goneTimer = setTimeout(() => void this.end(), SETUP_GONE_MS);
  }

  /** Let another setup begin, and the rotation go on. */
  private release(): void {
    clearTimeout(this.goneTimer);
    this.active = null;
    this.ending = false;
    this.options.holdRotation(false);
  }

  /** End the running setup. */
  private async end(): Promise<void> {
    this.ending = true;
    clearTimeout(this.goneTimer);
    const remote = this.options.remote();
    try {
      if (remote !== null && remote !== "loading") {
        const scroll = await answerOf(remote.scrollPosition());
        // Another source that was picked meanwhile stays.
        if (this.options.remote() === remote) await this.options.leave(scroll);
      }
    } catch {
      // The address was changed to one that cannot be shown: there is nothing to keep.
    }
    this.release();
  }
}
