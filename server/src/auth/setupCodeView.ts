/**
 * The setup code on the display: a card page of its own (`pages/setupcode`) whose picture lies over the content until
 * the code is withdrawn. A code that is asked for before Chromium runs is shown as soon as it does; without Chromium the
 * code is in the log only.
 */

import * as path from "node:path";
import * as z from "zod";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import type { CardBrowser } from "../render/chromiumCardHost";
import { createCardView } from "../sources/cardView";
import type { CardView } from "../sources/cardView";
import { CODE_PATTERN } from "./pinRules";

/** The folder of the page, in `pages/` and in `dist/templates/`. */
export const SETUP_CODE_PAGE = "setupcode";

/** The card of the page. */
export const SetupCodeCardSchema = z.object({
  code: z.string().regex(CODE_PATTERN),
  /** How long a code is valid. */
  minutes: z.number().int().positive(),
});
export type SetupCodeCard = z.infer<typeof SetupCodeCardSchema>;

/** What the view needs. */
export interface SetupCodeViewOptions {
  /** The folder of the built card pages (`dist/templates`). */
  readonly templatesDir: string;
  readonly minutes: number;
  readonly display: {
    /** Lay a picture over the content, or take it away (null). */
    showOverlay(image: RgbaImage | null): void;
    frameSize(): DisplaySize;
    /** What the connected panel can do: a round one gets the round form of the page. */
    readonly capabilities?: { readonly round?: true };
  };
  readonly log: { warn(message: string): void; debug(message: string): void };
}

/** Shows the setup code. */
export class SetupCodeView {
  private readonly options: SetupCodeViewOptions;
  private browser: CardBrowser | null = null;
  private code: string | null = null;
  private view: CardView | null = null;

  /** @param options the page and the display */
  constructor(options: SetupCodeViewOptions) {
    this.options = options;
  }

  /**
   * Chromium runs now: a code that waits is shown.
   * @param browser the browser
   */
  start(browser: CardBrowser): void {
    this.browser = browser;
    this.redraw();
  }

  /**
   * Show a code, or take it away.
   * @param code the digits, null for none
   */
  show(code: string | null): void {
    this.code = code;
    this.redraw();
    if (code === null) this.options.display.showOverlay(null);
  }

  /** Draw the code again (the display has another size now). */
  redraw(): void {
    this.view?.host.close();
    this.view = null;
    const { browser, code } = this;
    if (browser === null || code === null) return;
    const { templatesDir, minutes, display, log } = this.options;
    const view = createCardView({
      browser,
      indexPath: path.join(templatesDir, SETUP_CODE_PAGE, "index.html"),
      cardSchema: SetupCodeCardSchema,
      display: {
        // A capture that is running when the page closes is dropped by its host: it does not bring the code back.
        submit: (image) => display.showOverlay(image),
        frameSize: () => display.frameSize(),
        get capabilities() {
          return { ...display.capabilities };
        },
      },
      log,
    });
    this.view = view;
    view.host.sendCard({ code, minutes } satisfies SetupCodeCard);
    view.host.open().catch((error: unknown) => {
      log.warn(
        `The setup code could not be shown on the display (${errorMessage(error)}); it is in the log only.`,
      );
    });
  }
}
