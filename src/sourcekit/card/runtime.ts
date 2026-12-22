/**
 * Page runtime shared by the template cards: element lookup, the scaling to the
 * display size, the "painted" signal for the main process and the card/tick
 * skeleton of the cards whose text depends on the current time.
 *
 * Like the cards themselves this runs in the sandboxed template page: values are
 * only ever written with textContent / dataset / style properties by the callers.
 */

import { displayScale } from "../../shared/display/displayScale";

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
 * Scale the page to the display it is rendered for (D56): the layout is drawn for the 3.5" panel and is
 * enlarged by CSS `zoom` on a bigger one, so text, spacing and proportions stay the same. In portrait the extra
 * height of the page is offered to the CSS as the custom property `--extra` (layout pixels) and the width of a 1 px line as `--hair`, kept to whole device pixels. Re-applied on every
 * resize; call it before the first render and before the notifier is wired, so a resize is scaled before it is captured.
 */
export function fitToDisplay(): void {
  const root = document.documentElement;
  const apply = (): void => {
    const scale = displayScale(window.innerWidth, window.innerHeight);
    root.style.zoom = String(scale.zoom);
    root.style.setProperty("--extra", `${scale.extraHeight}px`);
    root.style.setProperty("--hair", `${scale.hairline}px`);
  };
  apply();
  window.addEventListener("resize", apply);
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
