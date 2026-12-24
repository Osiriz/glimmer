import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import golden from "../fixtures/panel-golden.json";
import { FakePort } from "../../../testContracts/fakePort";
import { imageToRgb565LE } from "../rgb565";
import type { Orientation, PanelDriver, SerialWriter } from "../panelDriver";
import { LcdCommRevA } from "./lcdRevA";
import { LcdCommRevB } from "./lcdRevB";
import { LcdCommRevC } from "./lcdRevC";
import { LcdCommRevD } from "./lcdRevD";
import { LcdCommWeAct } from "./lcdWeAct";
import { createSerialDriver } from "../panelDrivers";

// The fixture written by scripts/gen-panel-golden.py from the Python drivers.
const GoldenSchema = z.object({
  cases: z
    .array(
      z.object({
        panel: z.string(),
        width: z.number(),
        height: z.number(),
        answer: z.string(),
        calls: z.array(
          z.object({
            call: z.enum(["init", "screenOn", "screenOff", "brightness", "orientation", "picture"]),
            args: z.array(z.number()),
            bytes: z.number(),
            hex: z.string().optional(),
            sha256: z.string().optional(),
          }),
        ),
      }),
    )
    .min(1),
});

const { cases } = GoldenSchema.parse(golden);

type Case = (typeof cases)[number];

function driverOf({ panel, width, height }: Case, port: SerialWriter): PanelDriver {
  if (panel === "revA") return new LcdCommRevA(port, width, height);
  if (panel.startsWith("revB")) return new LcdCommRevB(port);
  if (panel.startsWith("revC")) return new LcdCommRevC(port, { width, height }, { next: 0 });
  return panel === "revD" ? new LcdCommRevD(port) : new LcdCommWeAct(port);
}

// The part of the test picture at (x, y); the same formula is in the script.
function picture(lcd: PanelDriver, x: number, y: number, width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0, i = 0; row < height; row++) {
    for (let column = 0; column < width; column++, i += 4) {
      const [px, py] = [x + column, y + row];
      data.set([px * 7 + py, px + py * 5, px * 3 + py * 11, 0], i);
    }
  }
  return lcd.capabilities.pixelFormat === "rgba" ? data : imageToRgb565LE({ data, width, height });
}

async function make(lcd: PanelDriver, call: Case["calls"][number]): Promise<void> {
  const [first = 0, y = 0, width = 0, height = 0] = call.args;
  switch (call.call) {
    case "init":
      await lcd.initSize();
      return;
    case "screenOn":
      return lcd.screenOn();
    case "screenOff":
      return lcd.screenOff();
    case "brightness":
      return lcd.setBrightness(first);
    case "orientation":
      return lcd.setOrientation(first as Orientation);
    case "picture": {
      const sent = await lcd.displayPilImage(picture(lcd, first, y, width, height), first, y, width, height);
      expect(sent).toBe(call.bytes);
    }
  }
}

// The fixture only knows the joined bytes; how they are split decides about the USB transfers (D26).
it.each([
  ["revB", 320 * 8],
  ["revD", 64 * 64],
  ["weAct", 320 * 4],
] as const)("%s writes a picture in pieces of its own size, each drained", async (protocol, piece) => {
  const port = new FakePort();
  const lcd = createSerialDriver({ protocol }, port);
  await lcd.displayPilImage(new Uint8Array(320 * 480 * 2));
  expect(Math.max(...port.writes.map((write) => write.length))).toBe(piece);
  expect(port.drains).toBe(port.writes.length);
});

describe("the serial drivers send the same bytes as the Python originals", () => {
  it.each(cases)("$panel", { timeout: 20_000 }, async (panel) => {
    let answer: Uint8Array | null = Uint8Array.from(Buffer.from(panel.answer, "hex"));
    const port = new FakePort(() => {
      const now = answer;
      // The originals read 1024 bytes after some commands; only revision C waits for them.
      answer = panel.panel.startsWith("revC") ? new Uint8Array(1024) : null;
      return now?.length ? now : null;
    });
    const lcd = driverOf(panel, port);
    for (const call of panel.calls) {
      await make(lcd, call);
      const sent = port.take();
      const what = `${call.call} ${call.args.join(" ")}`;
      expect({ what, bytes: sent.length }).toEqual({ what, bytes: call.bytes });
      if (call.hex === undefined) {
        const sha256 = createHash("sha256").update(sent).digest("hex");
        expect({ what, sha256 }).toEqual({ what, sha256: call.sha256 });
      } else {
        expect({ what, hex: Buffer.from(sent).toString("hex") }).toEqual({ what, hex: call.hex });
      }
    }
  });
});
