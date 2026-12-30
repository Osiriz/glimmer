/**
 * A display on the page: the card pages of the app in frames, fed with invented cards. Another picture comes in with the
 * tiles the app compares, eight by eight pixels.
 */

import { reducedMotion } from "./motion";

const TILE = 8;
const COVER_MS = 260;
const REVEAL_MS = 420;
/** A page that does not answer is shown all the same. */
const PATIENCE_MS = 2500;

export type Orientation = "portrait" | "landscape";

/** What a frame shows. */
export type Content =
  | { readonly page: string; readonly card: () => unknown; readonly round?: boolean }
  | { readonly url: string }
  | { readonly image: string; readonly alt: string };

/** A display. */
export class Screen {
  private readonly root: HTMLElement;
  private readonly tiles: HTMLCanvasElement;
  private current: HTMLElement | null;
  private feeding: { frame: HTMLIFrameElement; card: () => unknown } | null = null;
  private turn = 0;

  /**
   * @param root the element of the picture; what it holds is shown until the first card is there
   */
  constructor(root: HTMLElement) {
    this.root = root;
    this.current = root.querySelector<HTMLElement>(".picture");
    this.tiles = document.createElement("canvas");
    this.tiles.className = "tiles";
    this.tiles.ariaHidden = "true";
    root.append(this.tiles);
  }

  /** Hand the card on the display over again, with new values or colours. */
  refresh(): void {
    if (this.feeding) post(this.feeding.frame, this.feeding.card());
  }

  /**
   * Show something else.
   * @param content what to show
   * @param title what the frame is called for screen readers
   * @param change what to do while the tiles cover the picture
   * @returns when the picture is there
   */
  async show(content: Content, title: string, change?: () => void): Promise<void> {
    const turn = ++this.turn;
    const { element, ready } = this.load(content, title);
    await ready;
    if (turn !== this.turn) {
      element.remove();
      return;
    }
    await this.dissolve(() => {
      change?.();
      this.current?.remove();
      this.current = element;
      element.classList.remove("waiting");
    });
  }

  private load(content: Content, title: string): { element: HTMLElement; ready: Promise<void> } {
    if ("image" in content) {
      const image = new Image();
      image.className = "picture waiting";
      image.alt = content.alt;
      image.src = content.image;
      this.feeding = null;
      this.root.prepend(image);
      return { element: image, ready: image.decode().catch(() => undefined) };
    }
    const frame = document.createElement("iframe");
    frame.className = "picture waiting";
    frame.title = title;
    frame.tabIndex = -1;
    const ready = new Promise<void>((resolve) => {
      setTimeout(resolve, PATIENCE_MS);
      if ("url" in content) {
        this.feeding = null;
        frame.addEventListener("load", () => resolve());
        frame.src = content.url;
        return;
      }
      this.feeding = { frame, card: content.card };
      const listen = (event: MessageEvent<unknown>): void => {
        if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
        if (event.data === "ready") post(frame, content.card());
        if (event.data !== "rendered") return;
        window.removeEventListener("message", listen);
        resolve();
      };
      window.addEventListener("message", listen);
      frame.src = `cards/${content.page}/index.html${content.round ? "?round" : ""}`;
    });
    this.root.prepend(frame);
    return { element: frame, ready };
  }

  /**
   * Cover the picture tile by tile, change it and uncover it.
   * @param change changes the picture
   */
  private async dissolve(change: () => void): Promise<void> {
    if (reducedMotion() || document.hidden) {
      change();
      return;
    }
    const columns = Math.ceil(this.root.clientWidth / TILE);
    const rows = Math.ceil(this.root.clientHeight / TILE);
    const context = this.tiles.getContext("2d");
    if (!context) {
      change();
      return;
    }
    this.tiles.width = columns;
    this.tiles.height = rows;
    const style = getComputedStyle(this.root);
    const colors = [
      style.getPropertyValue("--primary"),
      style.getPropertyValue("--secondary"),
      "#05070a",
      "#0b0f16",
    ];
    const order = Array.from({ length: columns * rows }, (_, i) => {
      const slope = ((i % columns) / columns + Math.floor(i / columns) / rows) / 2;
      return {
        i,
        at: slope * 0.7 + Math.random() * 0.3,
        color: colors[Math.random() < 0.16 ? i % 2 : 2 + (i % 2)] ?? "#000",
      };
    }).toSorted((a, b) => a.at - b.at);
    await steps(COVER_MS, (from, to) => {
      for (const { i, color } of order.slice(from * order.length, to * order.length)) {
        context.fillStyle = color;
        context.fillRect(i % columns, Math.floor(i / columns), 1, 1);
      }
    });
    change();
    await steps(REVEAL_MS, (from, to) => {
      for (const { i } of order.slice(from * order.length, to * order.length)) {
        context.clearRect(i % columns, Math.floor(i / columns), 1, 1);
      }
    });
    context.clearRect(0, 0, columns, rows);
  }
}

/**
 * Hand a card to a card page.
 * @param frame the frame of the page
 * @param card the card
 */
function post(frame: HTMLIFrameElement, card: unknown): void {
  frame.contentWindow?.postMessage(card, location.origin);
}

/**
 * Do something in parts over a time.
 * @param duration the time in ms
 * @param part does the part from one share to another, 0 to 1
 * @returns when all of it is done
 */
function steps(duration: number, part: (from: number, to: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    let done = 0;
    let finished = false;
    const to = (share: number): void => {
      if (share > done) part(done, share);
      done = Math.max(done, share);
      if (done < 1 || finished) return;
      finished = true;
      resolve();
    };
    const frame = (now: number): void => {
      to(Math.min(1, Math.max(0, (now - start) / duration)));
      if (!finished) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // Without animation frames, in a hidden tab, the picture must still arrive.
    setTimeout(() => to(1), duration + 300);
  });
}
