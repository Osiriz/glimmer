import { describe, expect, it } from "vitest";
import { parseRich } from "./rich";

describe("parseRich", () => {
  it("splits plain, bold and code parts", () => {
    expect(parseRich("a **b** c `d` e")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " c " },
      { kind: "code", text: "d" },
      { kind: "text", text: " e" },
    ]);
  });

  it("returns one part for a plain text and none for an empty one", () => {
    expect(parseRich("plain")).toEqual([{ kind: "text", text: "plain" }]);
    expect(parseRich("")).toEqual([]);
  });

  it("keeps a marker without its partner as text", () => {
    expect(parseRich("a ** b")).toEqual([{ kind: "text", text: "a ** b" }]);
    expect(parseRich("a ` b")).toEqual([{ kind: "text", text: "a ` b" }]);
  });

  it("keeps an empty pair as text", () => {
    expect(parseRich("a **** b")).toEqual([{ kind: "text", text: "a **** b" }]);
  });

  it("does not nest: a marker inside code stays code", () => {
    expect(parseRich("`a **b** c`")).toEqual([{ kind: "code", text: "a **b** c" }]);
  });

  it("never produces markup: angle brackets stay text", () => {
    expect(parseRich("`<host>:<port>` <b>x</b>")).toEqual([
      { kind: "code", text: "<host>:<port>" },
      { kind: "text", text: " <b>x</b>" },
    ]);
  });
});
