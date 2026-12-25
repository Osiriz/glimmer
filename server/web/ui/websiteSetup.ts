/**
 * The setup of the webpage: a dialog with a live picture of the webpage on the display that takes clicks, scrolling and
 * keys. Thin DOM code: which input an event stands for is decided in `setupInput.ts`, the calls are in `api.ts`.
 */

import type { Api } from "../api";
import { InputQueue, inputOfKey, inputsOfText, pagePoint } from "../setupInput";
import { byId } from "./dom";
import { failure } from "./formKit";

/** Between two pictures while nothing is entered. */
const LOOK_MS = 1000;
/** After an input the page changes soon. */
const LOOK_SOON_MS = 250;
/** A finger or the mouse that moved farther than this did not click. */
const CLICK_SLOP_PX = 8;
/** A step of a mouse wheel that counts in lines instead of pixels. */
const LINE_PX = 16;

/** The dialog. */
export interface WebsiteSetupDialog {
  /** Begin a setup of the webpage on the display and open the dialog. */
  readonly open: () => Promise<void>;
}

/**
 * Wire the dialog of the shell.
 * @param api the calls
 * @param onProblem says on the page why no setup could begin
 * @param onClosed called when a setup has ended and the webpage was loaded again
 * @returns the dialog
 */
export function mountWebsiteSetup(
  api: Api,
  onProblem: (text: string) => void,
  onClosed: () => void,
): WebsiteSetupDialog {
  const dialog = byId<HTMLDialogElement>("website-setup-dialog");
  const screen = byId("website-setup-screen");
  const image = byId<HTMLImageElement>("website-setup-picture");
  const status = byId("website-setup-status");
  const field = byId<HTMLInputElement>("website-setup-text");
  /** The setup that runs. */
  let running: { readonly id: string; readonly queue: InputQueue } | null = null;
  /** Ends the wait for the next picture. */
  let wake: (() => void) | null = null;

  /**
   * Send the inputs and load pictures until the setup is over.
   * @param setup the setup
   * @returns resolves when it is over
   */
  const run = async (setup: NonNullable<typeof running>): Promise<void> => {
    let waitMs = LOOK_MS;
    while (running === setup) {
      const entered = setup.queue.next();
      const answer =
        entered === undefined ? await api.lookAtSetup(setup.id) : await api.enterInSetup(setup.id, entered);
      if (running !== setup) return;
      status.textContent = answer.ok ? "" : failure(answer.problem);
      if (!answer.ok && answer.problem.kind !== "network") {
        // Over: the dialog stays, so that the reason can be read.
        running = null;
        screen.inert = true;
        return;
      }
      if (answer.ok && answer.value !== null) image.src = `data:image/png;base64,${answer.value}`;
      if (entered !== undefined && answer.ok) {
        setup.queue.sent();
        waitMs = LOOK_SOON_MS;
        continue;
      }
      // What was entered while the picture was on its way does not wait. Without an answer the input is sent again later.
      if (answer.ok && setup.queue.next() !== undefined) continue;
      await pause(waitMs);
      waitMs = LOOK_MS;
    }
  };

  /**
   * Wait for the time of the next picture or the next input.
   * @param ms the longest wait
   * @returns resolves after the wait
   */
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  const enter = (...inputs: Parameters<InputQueue["add"]>[0][]): void => {
    if (running === null) return;
    for (const input of inputs) running.queue.add(input);
    wake?.();
  };

  /**
   * Where an event of the mouse or a finger is on the webpage.
   * @param event the event
   * @returns the pixel of the webpage, null before the first picture
   */
  const at = (event: MouseEvent): { x: number; y: number } | null =>
    pagePoint({ x: event.clientX, y: event.clientY }, image.getBoundingClientRect(), {
      width: image.naturalWidth,
      height: image.naturalHeight,
    });

  screen.addEventListener("keydown", (event) => {
    const input = inputOfKey(event);
    if (input === null) return;
    event.preventDefault();
    enter(input);
  });
  screen.addEventListener("paste", (event) => {
    event.preventDefault();
    enter(...inputsOfText(event.clipboardData?.getData("text/plain") ?? ""));
  });
  image.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : LINE_PX;
      const point = at(event);
      if (point !== null)
        enter({ type: "wheel", ...point, dx: event.deltaX * unit, dy: event.deltaY * unit });
    },
    { passive: false },
  );
  let start: { readonly x: number; readonly y: number } | null = null;
  image.addEventListener("pointerdown", (event) => {
    if (event.isPrimary && event.button === 0) start = at(event);
    image.setPointerCapture(event.pointerId);
  });
  image.addEventListener("pointercancel", () => {
    start = null;
  });
  image.addEventListener("pointerup", (event) => {
    const end = at(event);
    if (start === null || end === null) return;
    const [dx, dy] = [start.x - end.x, start.y - end.y];
    start = null;
    if (Math.hypot(dx, dy) <= CLICK_SLOP_PX) enter({ type: "click", ...end });
    // A finger pulls the page along; there is no wheel on a touch screen.
    else if (event.pointerType !== "mouse") enter({ type: "wheel", ...end, dx, dy });
  });

  byId("website-setup-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const inputs = inputsOfText(field.value);
    field.value = "";
    enter(...(inputs.length > 0 ? inputs : [{ type: "key", key: "Enter" } as const]));
  });

  byId("website-setup-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    const setup = running;
    running = null;
    wake?.();
    // What was on the webpage does not stay in this browser.
    image.removeAttribute("src");
    field.value = "";
    if (setup !== null) void api.closeSetup(setup.id).then(onClosed);
  });

  return {
    open: async () => {
      const opened = await api.openSetup();
      if (!opened.ok) {
        onProblem(failure(opened.problem));
        return;
      }
      const setup = { id: opened.value, queue: new InputQueue() };
      running = setup;
      status.textContent = "";
      screen.inert = false;
      dialog.showModal();
      screen.focus();
      void run(setup);
    },
  };
}
