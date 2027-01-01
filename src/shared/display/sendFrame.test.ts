import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CAPABILITIES } from "./panelDriver";
import { createPanelDiff, sendFrame } from "./sendFrame";
import type { TransferRecord } from "./transferHistory";

const W = 32;
const H = 32;

/** @returns a panel that takes everything, and what a frame is sent with */
function setup() {
  let clock = 1000;
  const records: TransferRecord[] = [];
  const diff = createPanelDiff(DEFAULT_CAPABILITIES, W, H);
  const send = (pixel: number) => {
    const frame = new Uint16Array(W * H);
    frame[0] = pixel;
    return sendFrame({
      lcd: {
        capabilities: DEFAULT_CAPABILITIES,
        displayPilImage: vi.fn(async (pixels: Uint8Array) => {
          clock += 25;
          return pixels.byteLength;
        }),
      },
      diff,
      frame: new Uint8Array(frame.buffer),
      record: (record) => records.push(record),
      now: () => clock,
      wallClock: () => 5,
    });
  };
  return { send, records };
}

describe("sendFrame", () => {
  it("records how long a transfer took", async () => {
    const { send, records } = setup();
    expect(await send(0)).toMatchObject({ kind: "full", ms: 25, at: 5 });
    expect(records).toHaveLength(1);
  });

  it("sends changed regions when nobody wants to know them", async () => {
    const { send } = setup();
    await send(0);
    expect(await send(1)).toMatchObject({ kind: "region", rects: 1 });
  });
});
