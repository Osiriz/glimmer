import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EDITOR_HOLD_MS, EditorHold } from "./editorHold";

const holdRotation = vi.fn();
let hold: EditorHold;

beforeEach(() => {
  vi.useFakeTimers();
  holdRotation.mockClear();
  hold = new EditorHold(holdRotation);
});
afterEach(() => {
  vi.useRealTimers();
});

it("holds the rotation once while a page keeps saying that the editor is open", () => {
  for (let time = 0; time < 5; time += 1) {
    hold.set(true);
    vi.advanceTimersByTime(EDITOR_HOLD_MS - 1);
  }
  expect(holdRotation.mock.calls).toEqual([[true]]);
  hold.set(false);
  expect(holdRotation.mock.calls).toEqual([[true], [false]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("lets the rotation go on when the page is gone", () => {
  hold.set(true);
  vi.advanceTimersByTime(EDITOR_HOLD_MS);
  expect(holdRotation.mock.calls).toEqual([[true], [false]]);
});

it("does nothing for an editor that was not open", () => {
  hold.set(false);
  expect(holdRotation).not.toHaveBeenCalled();
});
