import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redraw } from "./dom";

/** As much of an input as redraw uses. */
class Input {
  selectionStart: number;
  selectionEnd: number;
  readonly dataset: Record<string, string>;
  value: string;
  constructor(focus: string, value: string) {
    this.dataset = { focus };
    this.value = value;
    this.selectionStart = this.selectionEnd = value.length;
  }
  focus(): void {
    page.activeElement = this;
  }
  matches(): boolean {
    return false;
  }
  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
}

const page: { activeElement: Input | null } = { activeElement: null };

beforeEach(() => {
  vi.stubGlobal("HTMLInputElement", Input);
  vi.stubGlobal("document", page);
});
afterEach(() => vi.unstubAllGlobals());

function pane(...inputs: Input[]) {
  let children = inputs;
  return {
    scrollTop: 0,
    querySelectorAll: (selector: string) => (selector === "[data-focus]" ? children : []),
    replaceChildren: (...nodes: Input[]) => (children = nodes),
  } as unknown as HTMLElement;
}

describe("redraw", () => {
  it.each([
    ["a space at the end", "Living ", "Living"],
    ["the point of a decimal number", "1.", ""],
  ])("keeps %s of the field that is typed in", (_name, typed, drawn) => {
    const before = new Input("name", typed);
    const after = new Input("name", drawn);
    before.focus();
    redraw(pane(before), [after as unknown as Node]);
    expect([after.value, after.selectionStart, page.activeElement === after]).toEqual([
      typed,
      typed.length,
      true,
    ]);
  });

  it("does not move a text into another field", () => {
    const before = new Input("card 0 name", "Roof");
    const after = new Input("card 1 name", "Cellar");
    before.focus();
    redraw(pane(before), [after as unknown as Node]);
    expect(after.value).toBe("Cellar");
  });
});
