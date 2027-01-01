import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./copyText";

/**
 * A field as far as the helper uses it.
 * @returns the field
 */
function field(): HTMLTextAreaElement {
  return { value: "text", select: vi.fn() } as unknown as HTMLTextAreaElement;
}

/**
 * Stand in for the browser.
 * @param clipboard the clipboard, undefined without one
 * @param copied what the old command answers
 * @returns the old command
 */
function browser(clipboard: unknown, copied = true): ReturnType<typeof vi.fn> {
  const execCommand = vi.fn(() => copied);
  vi.stubGlobal("navigator", { clipboard });
  vi.stubGlobal("document", { execCommand });
  return execCommand;
}

afterEach(() => vi.unstubAllGlobals());

describe("copyText", () => {
  it("writes to the clipboard", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const execCommand = browser({ writeText });
    expect(await copyText(field())).toBe(true);
    expect(writeText).toHaveBeenCalledWith("text");
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("copies the selected field without a clipboard, as over plain http", async () => {
    const execCommand = browser(undefined);
    const source = field();
    expect(await copyText(source)).toBe(true);
    expect(source.select).toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("falls back to the old command when the clipboard refuses, and says when that fails too", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("denied")));
    browser({ writeText }, false);
    expect(await copyText(field())).toBe(false);
  });
});

describe("copyText after a refusing clipboard", () => {
  it("copies with the old command", async () => {
    const execCommand = browser({ writeText: () => Promise.reject(new Error("denied")) });
    expect(await copyText(field())).toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});
