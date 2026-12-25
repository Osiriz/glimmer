/**
 * The page with the code for setting up the PIN (`src/auth/setupCodeView.ts`): the digits in two groups, as they are
 * easier to read across a room, and how long they are valid. The card was checked on the server. The page has no clock:
 * the server takes it off the display when the code is not valid any more.
 */

import { createRenderNotifier, el, fitToDisplay } from "../../../src/sourcekit/card/runtime";

/** The card (`SetupCodeCardSchema`). */
interface SetupCodeCard {
  readonly code: string;
  readonly minutes: number;
}

fitToDisplay();

const notify = createRenderNotifier(400);

window.templateBridge.onCard((value) => {
  const card = value as SetupCodeCard;
  const half = card.code.length / 2;
  el("first").textContent = card.code.slice(0, half);
  el("second").textContent = card.code.slice(half);
  el("minutes").textContent = String(card.minutes);
  notify();
});

window.addEventListener("resize", () => notify());
