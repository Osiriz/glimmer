import { describe, expect, it } from "vitest";
import { PANEL_PROTOCOLS } from "../display/panelModels";
import { replyExcerpt } from "./replyExcerpt";

const long = Uint8Array.from({ length: 64 }, (_, i) => i);

describe("replyExcerpt", () => {
  it.each([
    ["revA", 6],
    ["revB", 10],
    ["revC", 4],
    ["beadaPanel", 20],
    ["trofeo", 16],
  ] as const)("shows at most %s bytes of %s", (protocol, limit) => {
    expect(replyExcerpt(protocol, long).split(" ")).toHaveLength(limit);
  });

  it("shows a Rev C answer further only when it starts like a panel", () => {
    const panel = new TextEncoder().encode("chs_5inch.dev1_rom1.87 and more");
    expect(replyExcerpt("revC", panel).split(" ")).toHaveLength(23);
    const console = new TextEncoder().encode("myhost login: ");
    expect(replyExcerpt("revC", console)).toBe("6d 79 68 6f");
    expect(replyExcerpt("revC", new TextEncoder().encode("chs"))).toBe("63 68 73");
  });

  it("writes two digits per byte and shows a short answer whole", () => {
    expect(replyExcerpt("revA", Uint8Array.from([2, 255]))).toBe("02 ff");
    expect(replyExcerpt("revA", new Uint8Array())).toBe("");
  });

  it("shows nothing for a protocol without a rule", () => {
    const silent = PANEL_PROTOCOLS.filter((protocol) => replyExcerpt(protocol, long) === "");
    expect(silent).toEqual(["revD", "weAct", "turingUsb", "corsair"]);
  });

  describe("the text protocols", () => {
    it("shows the status line of an answer, and never the body with its serial number", () => {
      const answer = new TextEncoder().encode('1 200\r\nAckNumber=2\r\n\r\n{"sn":"SECRET"}');
      for (const protocol of ["thermaltake", "coolerMaster", "aigo"] as const) {
        expect(replyExcerpt(protocol, answer)).toBe('"1 200"');
      }
    });

    it("takes a line that ends in LF only, and an empty answer as nothing", () => {
      expect(replyExcerpt("aigo", new TextEncoder().encode("1 200\nAckNumber=2"))).toBe('"1 200"');
      expect(replyExcerpt("aigo", new Uint8Array())).toBe("");
    });
  });
});

describe("replyExcerpt and what could be private", () => {
  it("shows a Rev C answer no further when only some bytes match a panel", () => {
    // A console of a Linux board behind the same USB IDs: "c" as a panel starts, then its host name.
    const console = new TextEncoder().encode("cubie login: ");
    expect(replyExcerpt("revC", console)).toBe("63 75 62 69");
  });

  it("shows a status line without a break whole, and cuts a short one at its break", () => {
    expect(replyExcerpt("aigo", new TextEncoder().encode("1 200"))).toBe('"1 200"');
    expect(replyExcerpt("aigo", new TextEncoder().encode("1\nSECRET"))).toBe('"1"');
  });
});
