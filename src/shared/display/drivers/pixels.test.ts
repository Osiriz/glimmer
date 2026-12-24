import { describe, expect, it } from "vitest";
import { toBigEndian565, turnPixels, turnRect, type QuarterTurns } from "./pixels";

// 3 wide, 2 high:  1 2 3 / 4 5 6.
const size = { width: 3, height: 2 };
const TURNED: Record<QuarterTurns, number[]> = {
  0: [1, 2, 3, 4, 5, 6],
  1: [4, 1, 5, 2, 6, 3],
  2: [6, 5, 4, 3, 2, 1],
  3: [3, 6, 2, 5, 1, 4],
};

describe("turnPixels", () => {
  it.each([0, 1, 2, 3] as const)("turns by %s quarter turns, for 2 and 4 bytes per pixel", (turns) => {
    const two = turnPixels(new Uint8Array(Uint16Array.of(1, 2, 3, 4, 5, 6).buffer), size, 2, turns);
    expect([...new Uint16Array(two.buffer)]).toEqual(TURNED[turns]);
    const four = turnPixels(new Uint8Array(Uint32Array.of(1, 2, 3, 4, 5, 6).buffer), size, 4, turns);
    expect([...new Uint32Array(four.buffer)]).toEqual(TURNED[turns]);
  });
});

describe("turnRect", () => {
  it.each([0, 1, 2, 3] as const)(
    "finds a part where the turned picture has it (%s quarter turns)",
    (turns) => {
      const frame = { width: 7, height: 5 };
      const rect = { x: 1, y: 2, width: 4, height: 2 };
      const whole = Uint32Array.from({ length: 35 }, (_unused, i) => i);
      const part = new Uint32Array(8);
      for (let i = 0; i < 8; i++) part[i] = whole[(rect.y + (i >> 2)) * 7 + rect.x + (i & 3)]!;

      const turnedWhole = new Uint32Array(turnPixels(new Uint8Array(whole.buffer), frame, 4, turns).buffer);
      const turnedPart = new Uint32Array(turnPixels(new Uint8Array(part.buffer), rect, 4, turns).buffer);
      const at = turnRect(rect, frame, turns);
      const stride = turns % 2 === 0 ? frame.width : frame.height;
      const found = [...turnedPart].map(
        (_pixel, i) => turnedWhole[(at.y + Math.floor(i / at.width)) * stride + at.x + (i % at.width)],
      );
      expect(found).toEqual([...turnedPart]);
    },
  );
});

describe("toBigEndian565", () => {
  it("swaps the bytes of every pixel", () => {
    expect([...toBigEndian565(Uint8Array.of(1, 2, 3, 4))]).toEqual([2, 1, 4, 3]);
  });
});
