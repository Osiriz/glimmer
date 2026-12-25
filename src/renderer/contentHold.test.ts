import { expect, it, vi } from "vitest";
import { holdContent, onContentReleased } from "./contentHold";
import { state } from "./state";

it("holds the content while an editor is open and lets the rest catch up when it is closed", () => {
  // Nobody waits yet.
  holdContent(false);
  const release = vi.fn();
  onContentReleased(release);
  holdContent(true);
  expect(state.editorOpen).toBe(true);
  expect(release).not.toHaveBeenCalled();
  holdContent(false);
  expect(state.editorOpen).toBe(false);
  expect(release).toHaveBeenCalledTimes(1);
});
