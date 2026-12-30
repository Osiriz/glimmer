/**
 * Page runtime shared by the template cards: element lookup, the scaling to the
 * display size, the "painted" signal for the main process and the card/tick
 * skeleton of the cards whose text depends on the current time.
 *
 * Like the cards themselves this runs in the sandboxed template page: values are
 * only ever written with textContent / dataset / style properties by the callers.
 */

import { displayScale } from "../../shared/display/displayScale";
import { ROUND_SIZE } from "../roundShapes";

/**
 * Look up a required element of the static template.
 * @param id the element id
 * @returns the element
 * @throws Error when the template markup lacks the element
 */
export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Template element #${id} is missing.`);
  return found as T;
}

/**
 * Mark whether the page currently shows a waiting or error message instead of card data.
 * @param showingMessage true while the message card is visible
 * @returns nothing
 */
export function setRoundMessage(showingMessage: boolean): void {
  document.documentElement.toggleAttribute("data-message", showingMessage);
}

/**
 * Scale the page to the display it is rendered for (D56): the layout is drawn for the 3.5" panel and is
 * enlarged by CSS `zoom` on a bigger one, so text, spacing and proportions stay the same. In portrait the extra
 * height of the page is offered to the CSS as the custom property `--extra` (layout pixels) and the width of a 1 px line as `--hair`, kept to whole device pixels. Re-applied on every
 * resize; call it before the first render and before the notifier is wired, so a resize is scaled before it is captured.
 *
 * It also marks a round display with `data-round` on the root element, which the round view of a card is styled by
 * (round.css). That view is drawn for 480 pixels. A change of the shape is passed on as a resize, so the page lays
 * itself out again and reports the new picture.
 * @returns nothing
 */
export function fitToDisplay(): void {
  const root = document.documentElement;
  const apply = (): void => {
    const scale = displayScale(window.innerWidth, window.innerHeight);
    const round = root.hasAttribute("data-round");
    root.style.zoom = String(
      round ? Math.min(window.innerWidth, window.innerHeight) / ROUND_SIZE : scale.zoom,
    );
    root.style.setProperty("--extra", `${scale.extraHeight}px`);
    root.style.setProperty("--hair", `${scale.hairline}px`);
  };
  apply();
  window.addEventListener("resize", apply);
  window.templateBridge.onRound?.((round) => {
    if (root.hasAttribute("data-round") === round) return;
    root.toggleAttribute("data-round", round);
    window.dispatchEvent(new Event("resize"));
  });
}

/**
 * Create the function that tells the main process the page painted (it then
 * captures the frame). Only the newest call per page counts.
 * @param timeoutMs upper bound for the whole wait; covers a page that gets no animation frames
 * @returns notify(images): waits until the given images are decoded (a failed decode does not
 *   block), then two frames (styles applied, then painted), then reports
 */
export function createRenderNotifier(timeoutMs: number): (images?: readonly HTMLImageElement[]) => void {
  let pending = 0;
  return (images = []) => {
    const token = ++pending;
    let done = false;
    const fire = (): void => {
      if (done || token !== pending) return;
      done = true;
      window.templateBridge.rendered();
    };
    const afterFrames = (): void => {
      requestAnimationFrame(() => requestAnimationFrame(fire));
    };
    if (images.length === 0) afterFrames();
    else {
      // Data-URL images decode asynchronously; capturing before that would show a gap, and an
      // unchanged card is never republished.
      void Promise.allSettled(images.map((img) => img.decode())).then(afterFrames);
    }
    setTimeout(fire, timeoutMs);
  };
}

/** The sizes of the rows of a list of people, biggest first; the style sheet names the biggest of a layout (--largest). */
export const ROW_SIZES: readonly string[] = ["xl", "l", "m"];

/**
 * Hide the rows of a list from the first one on that ends below it, so that there is no gap.
 * @param list the list, the offset parent of its rows
 * @param rows its rows
 * @returns whether all of them fit
 */
export function hideOverflow(list: HTMLElement, rows: readonly HTMLElement[]): boolean {
  for (const row of rows) row.hidden = false;
  let overflow = false;
  for (const row of rows) {
    overflow ||= row.offsetTop + row.offsetHeight > list.clientHeight;
    row.hidden = overflow;
  }
  return !overflow;
}

const pixels = (value: string): number => Number.parseFloat(value) || 0;

/**
 * The same for a list that spreads its rows: their heights are added up, because their positions say nothing. Rows the
 * style sheet does not offer at this size have no height and are not counted.
 * @param list the list
 * @returns the number of rows that are shown
 */
export function hideOverflowByHeight(list: HTMLElement): number {
  const rows = childElements(list);
  for (const row of rows) row.hidden = false;
  const style = getComputedStyle(list);
  const limit = pixels(style.height) - pixels(style.paddingTop);
  const gap = pixels(style.rowGap);
  let used = -gap;
  let shown = 0;
  for (const row of rows) {
    const height = pixels(getComputedStyle(row).height);
    if (height === 0) continue;
    used += gap + height;
    // Fractions of a pixel do not hide a row.
    row.hidden = used > limit + 0.5;
    if (!row.hidden) shown++;
  }
  return shown;
}

/**
 * The children of an element.
 * @param parent the element
 * @returns its HTML children
 */
export function childElements(parent: HTMLElement): HTMLElement[] {
  return [...parent.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
}

/** Options of {@link mountTickingCard}. */
export interface TickingCardOptions<Card, Message extends Card, View> {
  /** How often the view is re-evaluated (its text depends on the current time). */
  readonly tickMs: number;
  /** Reports the page as painted (see {@link createRenderNotifier}). */
  readonly notify: () => void;
  /** Whether the card is a status/error message. */
  readonly isMessage: (card: Card) => card is Message;
  /** Show a status/error card. */
  readonly showMessage: (card: Message) => void;
  /** Build the view model of a live card for the given time. */
  readonly buildView: (card: Exclude<Card, Message>, nowMs: number) => View;
  /** Write the view model into the page. */
  readonly showView: (view: View) => void;
}

/**
 * Wire a card page whose content depends on the current time: it renders every
 * incoming card, re-evaluates the live card on a slow timer and reports a
 * repaint only when the visible content really changed (the main process
 * captures the page only then). A resize re-lays out the page: capture again.
 * @param options the page's callbacks and tick interval
 */
export function mountTickingCard<Card, Message extends Card, View>(
  options: TickingCardOptions<Card, Message, View>,
): void {
  let current: Exclude<Card, Message> | null = null;
  let lastSignature = "";
  let ticker: ReturnType<typeof setInterval> | null = null;

  /**
   * Render the current live card for the present time.
   * @returns true when the visible content differs from the last render
   */
  const render = (): boolean => {
    if (!current) return false;
    const view = options.buildView(current, Date.now());
    const signature = JSON.stringify(view);
    if (signature === lastSignature) return false;
    lastSignature = signature;
    options.showView(view);
    return true;
  };

  window.templateBridge.onCard((raw) => {
    const card = raw as Card;
    if (ticker) clearInterval(ticker);
    ticker = null;
    lastSignature = "";
    if (options.isMessage(card)) {
      current = null;
      options.showMessage(card);
    } else {
      current = card as Exclude<Card, Message>;
      render();
      ticker = setInterval(() => {
        if (render()) options.notify();
      }, options.tickMs);
    }
    options.notify();
  });

  window.addEventListener("resize", () => options.notify());
}
