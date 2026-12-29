import { describe, expect, it } from "vitest";
import { PANEL_PROTOCOLS } from "../display/panelModels";
import { replyExcerpt } from "./replyExcerpt";

const long = Uint8Array.from({ length: 64 }, (_, i) => i);

describe("replyExcerpt", () => {
  it.each([
    ["revA", 6],
    ["revB", 10],
    ["revC", 23],
    ["beadaPanel", 20],
  ] as const)("shows at most %s bytes of %s", (protocol, limit) => {
    expect(replyExcerpt(protocol, long).split(" ")).toHaveLength(limit);
  });

  it("writes two digits per byte and shows a short answer whole", () => {
    expect(replyExcerpt("revA", Uint8Array.from([2, 255]))).toBe("02 ff");
    expect(replyExcerpt("revA", new Uint8Array())).toBe("");
  });

  it("shows nothing for a protocol without a rule", () => {
    const silent = PANEL_PROTOCOLS.filter((protocol) => replyExcerpt(protocol, long) === "");
    expect(silent).toEqual(["revD", "weAct", "turingUsb"]);
  });
});
