/**
 * Preload of the frame page of the website's setup window (sandboxed, D55). The frame page is as large as the
 * display; the webpage is a view of its own on top of it, and this script tells the main process where the frame is
 * scrolled to, so the webpage is moved along (the main process works out the visible part itself). It exposes nothing
 * to the page: the page is static and has no script.
 */

import { ipcRenderer } from "electron";

/** The parts of the page this script uses (the main process's type check has no DOM types). */
interface FrameGlobals {
  readonly window: {
    readonly scrollX: number;
    readonly scrollY: number;
    addEventListener(type: "scroll" | "resize", listener: () => void, options?: { passive: boolean }): void;
  };
  readonly document: {
    getElementById(id: string): { readonly style: { width: string; height: string } } | null;
  };
}

const { window, document } = globalThis as unknown as FrameGlobals;

/** The largest size the frame accepts (the IPC schema's bound). */
const MAX_EXTENT = 16384;

/**
 * Whether a value is a usable side length of the display.
 * @param value the value from the main process
 * @returns true for a whole number from 1 to the bound
 */
function isExtent(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_EXTENT;
}

/**
 * A scroll offset as the IPC schema takes it: a whole number from 0 to the bound.
 * @param value the offset (fractional at a scaled screen)
 * @returns the offset, rounded and within the bounds
 */
function offset(value: number): number {
  return Math.min(MAX_EXTENT, Math.max(0, Math.round(value)));
}

/** Tell the main process where the frame is scrolled to. */
function report(): void {
  ipcRenderer.send("setupFrame:scroll", offset(window.scrollX), offset(window.scrollY));
}

// The size of the display (also after another display or a turn): the frame becomes as large.
ipcRenderer.on("setupFrame:size", (_event, width: unknown, height: unknown) => {
  const page = document.getElementById("page");
  if (!page || !isExtent(width) || !isExtent(height)) return;
  page.style.width = `${width}px`;
  page.style.height = `${height}px`;
  report();
});

window.addEventListener("scroll", report, { passive: true });
window.addEventListener("resize", report);
