/**
 * What the setup of the webpage sends: which input a key stands for, where a click on the scaled picture is on the
 * webpage, and the queue of the inputs. One input is sent at a time (they must arrive in order), and what comes in
 * faster is put together: the letters of a word, the steps of the mouse wheel.
 */

import type { SetupInput } from "../src/sources/websiteSetup";

/** The longest text of one input, as the server takes it. */
export const MAX_TEXT = 1000;
/** The farthest one input scrolls, as the server takes it. */
export const MAX_DISTANCE = 10_000;

/** The part of a keyboard event that counts. */
export interface PressedKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

/** The keys that are sent under the name the browser gives them. */
const NAMED_KEYS = [
  "Enter",
  "Tab",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
] as const satisfies readonly Extract<SetupInput, { type: "key" }>["key"][];

/**
 * The input a key stands for.
 * @param pressed the key
 * @returns the input, or null for a key that stays with the browser (Escape, shortcuts, Ctrl+V)
 */
export function inputOfKey(pressed: PressedKey): SetupInput | null {
  const { key, ctrlKey, metaKey, altKey, shiftKey } = pressed;
  // AltGr, which many layouts need for @, comes as Ctrl and Alt together.
  const shortcut = (ctrlKey || metaKey) && !(ctrlKey && altKey);
  if (shortcut) return key.toLowerCase() === "a" ? { type: "key", key: "ControlOrMeta+A" } : null;
  if (key === "Tab" && shiftKey) return { type: "key", key: "Shift+Tab" };
  const named = NAMED_KEYS.find((name) => name === key);
  if (named !== undefined) return { type: "key", key: named };
  // A key that is a character has it as its name; all others have a longer name ("F5", "Shift", "Dead").
  return Array.from(key).length === 1 ? { type: "text", text: key } : null;
}

/**
 * The inputs for a text that was pasted: without line breaks and other control characters, in parts the server takes.
 * @param text the text
 * @returns the inputs
 */
export function inputsOfText(text: string): SetupInput[] {
  const characters = Array.from(text.replaceAll(/\p{Cc}+/gu, " ").trim());
  const inputs: SetupInput[] = [];
  // A character can count twice in the length the server checks, so a part has half as many.
  for (let start = 0; start < characters.length; start += MAX_TEXT / 2) {
    inputs.push({ type: "text", text: characters.slice(start, start + MAX_TEXT / 2).join("") });
  }
  return inputs;
}

/** A box on the screen, or a size. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Scale an offset on the picture to the webpage.
 * @param offset the offset on the picture
 * @param shown the length of the picture
 * @param real the length of the webpage
 * @returns the pixel, always inside the webpage
 */
function place(offset: number, shown: number, real: number): number {
  return Math.min(real - 1, Math.max(0, Math.floor((offset / shown) * real)));
}

/**
 * Where a point on the picture is on the webpage.
 * @param point the point in the window
 * @param point.x from the left
 * @param point.y from the top
 * @param box the picture in the window
 * @param size the size of the webpage
 * @param size.width its width
 * @param size.height its height
 * @returns the pixel of the webpage, always inside it; null while there is no picture (its size is 0)
 */
export function pagePoint(
  point: { readonly x: number; readonly y: number },
  box: Box,
  size: { readonly width: number; readonly height: number },
): { x: number; y: number } | null {
  if (size.width === 0 || size.height === 0) return null;
  return {
    x: place(point.x - box.left, box.width, size.width),
    y: place(point.y - box.top, box.height, size.height),
  };
}

/**
 * A distance the server takes.
 * @param distance the distance
 * @returns a whole number within the limits
 */
function bounded(distance: number): number {
  return Math.max(-MAX_DISTANCE, Math.min(MAX_DISTANCE, Math.round(distance)));
}

/**
 * Put two inputs together.
 * @param last the input that waits
 * @param next the one after it
 * @returns the one input that does the same, or null when there is none
 */
function merged(last: SetupInput | undefined, next: SetupInput): SetupInput | null {
  if (last?.type === "text" && next.type === "text") {
    const text = last.text + next.text;
    return text.length <= MAX_TEXT ? { type: "text", text } : null;
  }
  if (last?.type === "wheel" && next.type === "wheel") {
    return { ...next, dx: bounded(last.dx + next.dx), dy: bounded(last.dy + next.dy) };
  }
  return null;
}

/** The inputs that wait to be sent. */
export class InputQueue {
  private readonly waiting: SetupInput[] = [];

  /**
   * Add an input.
   * @param input the input
   */
  add(input: SetupInput): void {
    const next = input.type === "wheel" ? { ...input, dx: bounded(input.dx), dy: bounded(input.dy) } : input;
    const both = merged(this.waiting.at(-1), next);
    if (both === null) this.waiting.push(next);
    else this.waiting[this.waiting.length - 1] = both;
  }

  /**
   * Take the next input.
   * @returns the input, undefined when none waits
   */
  take(): SetupInput | undefined {
    return this.waiting.shift();
  }
}
