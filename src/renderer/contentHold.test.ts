import { expect, it, vi } from "vitest";
import { closeEditor, holdContent, onContentReleased, releaseContent } from "./contentHold";
import { state } from "./state";

it("holds the content while an editor is open and lets the rest catch up when it is closed", () => {
  // Nobody waits yet.
  releaseContent();
  const release = vi.fn();
  onContentReleased(release);
  holdContent(vi.fn());
  expect(state.editorOpen).toBe(true);
  expect(release).not.toHaveBeenCalled();
  releaseContent();
  expect(state.editorOpen).toBe(false);
  expect(release).toHaveBeenCalledTimes(1);
});

it("closes the open editor, and nothing when there is none", () => {
  const close = vi.fn();
  closeEditor();
  holdContent(close);
  expect(close).not.toHaveBeenCalled();
  closeEditor();
  expect(close).toHaveBeenCalledTimes(1);
  releaseContent();
  closeEditor();
  expect(close).toHaveBeenCalledTimes(1);
});
