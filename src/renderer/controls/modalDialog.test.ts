import { beforeEach, describe, expect, it } from "vitest";
import { isOutside, wireModalDialog } from "./modalDialog";

/** Minimal stand-in for the dialog and its buttons: an EventTarget that counts the calls. */
class FakeControl extends EventTarget {
  showModalCalls = 0;
  closeCalls = 0;
  showModal(): void {
    this.showModalCalls++;
  }
  close(): void {
    this.closeCalls++;
  }
  getBoundingClientRect(): DOMRectReadOnly {
    return { left: 100, right: 500, top: 50, bottom: 450 } as DOMRectReadOnly;
  }
}

/**
 * A click event at a point of the viewport.
 * @param x the horizontal position
 * @param y the vertical position
 * @param target the element the click hits (default: the event's own dispatch target)
 * @returns the event
 */
function clickAt(x: number, y: number, target?: EventTarget): Event {
  const event = new Event("click");
  Object.defineProperty(event, "clientX", { value: x });
  Object.defineProperty(event, "clientY", { value: y });
  if (target) Object.defineProperty(event, "target", { value: target });
  return event;
}

let dialog: FakeControl;
let openButton: FakeControl;
let closeButton: FakeControl;

beforeEach(() => {
  dialog = new FakeControl();
  openButton = new FakeControl();
  closeButton = new FakeControl();
  wireModalDialog(
    dialog as unknown as HTMLDialogElement,
    openButton as unknown as HTMLButtonElement,
    closeButton as unknown as HTMLButtonElement,
  );
});

describe("wireModalDialog", () => {
  it("opens modally", () => {
    openButton.dispatchEvent(new Event("click"));
    expect(dialog.showModalCalls).toBe(1);
  });

  it("closes via the close button", () => {
    closeButton.dispatchEvent(new Event("click"));
    expect(dialog.closeCalls).toBe(1);
  });

  it.each([
    [99, 200],
    [501, 200],
    [300, 49],
    [300, 451],
  ])("closes on a backdrop click at (%i, %i)", (x, y) => {
    dialog.dispatchEvent(clickAt(x, y));
    expect(dialog.closeCalls).toBe(1);
  });

  it("stays open on a click on its own padding (the dialog is the target, the point is inside its box)", () => {
    dialog.dispatchEvent(clickAt(100, 50));
    dialog.dispatchEvent(clickAt(500, 450));
    dialog.dispatchEvent(clickAt(300, 200));
    expect(dialog.closeCalls).toBe(0);
  });

  it("stays open on a click on a control inside, wherever the point is", () => {
    dialog.dispatchEvent(clickAt(10, 10, new FakeControl()));
    expect(dialog.closeCalls).toBe(0);
  });
});

describe("isOutside", () => {
  const box = { left: 0, right: 10, top: 0, bottom: 10 } as DOMRectReadOnly;

  it("counts the edges as inside", () => {
    expect(isOutside(box, 0, 0)).toBe(false);
    expect(isOutside(box, 10, 10)).toBe(false);
  });

  it("finds a point beyond any edge", () => {
    expect(isOutside(box, -1, 5)).toBe(true);
    expect(isOutside(box, 11, 5)).toBe(true);
    expect(isOutside(box, 5, -1)).toBe(true);
    expect(isOutside(box, 5, 11)).toBe(true);
  });
});
