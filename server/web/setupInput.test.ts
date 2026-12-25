import { describe, expect, it } from "vitest";
import { SetupInputSchema } from "../src/sources/websiteSetup";
import { InputQueue, inputOfKey, inputsOfText, MAX_DISTANCE, MAX_TEXT, pagePoint } from "./setupInput";
import type { PressedKey } from "./setupInput";

/**
 * A pressed key.
 * @param key its name
 * @param held the keys held with it
 * @returns the event
 */
function press(key: string, held: Partial<PressedKey> = {}): PressedKey {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held };
}

describe("inputOfKey", () => {
  it.each(["a", "Ä", "@", " ", "🙂"])("types the character %s", (key) => {
    expect(inputOfKey(press(key))).toEqual({ type: "text", text: key });
  });

  it("types a character that needs AltGr", () => {
    expect(inputOfKey(press("@", { ctrlKey: true, altKey: true }))).toEqual({ type: "text", text: "@" });
  });

  it.each(["Enter", "Tab", "Backspace", "ArrowDown", "PageUp"])("sends the key %s", (key) => {
    const input = inputOfKey(press(key));
    expect(input).toEqual({ type: "key", key });
    expect(SetupInputSchema.safeParse(input).success).toBe(true);
  });

  it("tells Shift+Tab from Tab, and Shift changes no other key", () => {
    expect(inputOfKey(press("Tab", { shiftKey: true }))).toEqual({ type: "key", key: "Shift+Tab" });
    expect(inputOfKey(press("Enter", { shiftKey: true }))).toEqual({ type: "key", key: "Enter" });
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])("selects everything with %j and A", (held) => {
    expect(inputOfKey(press("a", held))).toEqual({ type: "key", key: "ControlOrMeta+A" });
    expect(inputOfKey(press("A", held))).toEqual({ type: "key", key: "ControlOrMeta+A" });
    expect(inputOfKey(press("v", held))).toBeNull();
    expect(inputOfKey(press("Enter", held))).toBeNull();
  });

  it.each(["Escape", "F5", "Shift", "Dead"])("leaves %s to the browser", (key) => {
    expect(inputOfKey(press(key))).toBeNull();
  });
});

describe("inputsOfText", () => {
  it("takes line breaks and control characters out", () => {
    expect(inputsOfText("\r\none\r\ntwo\tthree\n")).toEqual([{ type: "text", text: "one two three" }]);
    expect(inputsOfText("\n")).toEqual([]);
  });

  it("cuts a long text into parts the server takes, and no character in two", () => {
    const text = "🙂".repeat(MAX_TEXT + 1);
    const inputs = inputsOfText(text);
    expect(inputs).toHaveLength(3);
    for (const input of inputs) expect(SetupInputSchema.safeParse(input).success).toBe(true);
    expect(inputs.map((input) => (input.type === "text" ? input.text : "")).join("")).toBe(text);
  });
});

describe("pagePoint", () => {
  const box = { left: 10, top: 20, width: 160, height: 240 };
  const size = { width: 320, height: 480 };

  it("scales a point of the picture to the webpage", () => {
    expect(pagePoint({ x: 10, y: 20 }, box, size)).toEqual({ x: 0, y: 0 });
    expect(pagePoint({ x: 90, y: 80 }, box, size)).toEqual({ x: 160, y: 120 });
  });

  it("stays inside the webpage", () => {
    expect(pagePoint({ x: 170, y: 260 }, box, size)).toEqual({ x: 319, y: 479 });
    expect(pagePoint({ x: 0, y: 0 }, box, size)).toEqual({ x: 0, y: 0 });
  });

  it("is nowhere without a picture", () => {
    expect(pagePoint({ x: 20, y: 30 }, box, { width: 0, height: 480 })).toBeNull();
    expect(pagePoint({ x: 20, y: 30 }, box, { width: 320, height: 0 })).toBeNull();
  });
});

/**
 * What a queue gives out.
 * @param inputs what is added
 * @returns the inputs in order
 */
function pass(...inputs: Parameters<InputQueue["add"]>[0][]) {
  const queue = new InputQueue();
  for (const input of inputs) queue.add(input);
  return inputs.concat(inputs[0]!).flatMap(() => {
    const next = queue.next();
    queue.sent();
    return next?.input ?? [];
  });
}

describe("InputQueue", () => {
  it("puts letters and wheel steps together, and keeps the order of the rest", () => {
    expect(
      pass(
        { type: "text", text: "a" },
        { type: "text", text: "b" },
        { type: "key", key: "Tab" },
        { type: "key", key: "Tab" },
        { type: "text", text: "c" },
        { type: "wheel", x: 1, y: 1, dx: 1, dy: 10.4 },
        { type: "wheel", x: 2, y: 3, dx: 2, dy: 20 },
        { type: "click", x: 5, y: 5 },
      ),
    ).toEqual([
      { type: "text", text: "ab" },
      { type: "key", key: "Tab" },
      { type: "key", key: "Tab" },
      { type: "text", text: "c" },
      { type: "wheel", x: 2, y: 3, dx: 3, dy: 30 },
      { type: "click", x: 5, y: 5 },
    ]);
  });

  it("gives out the same input until it was sent, and puts nothing together with it", () => {
    const queue = new InputQueue();
    expect(queue.next()).toBeUndefined();
    queue.add({ type: "text", text: "a" });
    const first = { number: 1, input: { type: "text", text: "a" } };
    expect(queue.next()).toEqual(first);
    queue.add({ type: "text", text: "b" });
    queue.add({ type: "text", text: "c" });
    expect(queue.next()).toEqual(first);
    queue.sent();
    expect(queue.next()).toEqual({ number: 2, input: { type: "text", text: "bc" } });
    queue.sent();
    expect(queue.next()).toBeUndefined();
  });

  it("stays within what the server takes", () => {
    const full = "x".repeat(MAX_TEXT - 1);
    expect(pass({ type: "text", text: full }, { type: "text", text: "y" })).toHaveLength(1);
    expect(pass({ type: "text", text: full }, { type: "text", text: "yz" })).toHaveLength(2);
    const far = { type: "wheel", x: 1, y: 1, dx: -MAX_DISTANCE * 2, dy: MAX_DISTANCE } as const;
    expect(pass(far)).toEqual([{ ...far, dx: -MAX_DISTANCE }]);
    expect(pass(far, far)).toEqual([{ ...far, dx: -MAX_DISTANCE }]);
  });
});
