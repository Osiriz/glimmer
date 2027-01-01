import { describe, expect, it } from "vitest";
import { parseAttributeBindings } from "./bindings";

describe("parseAttributeBindings", () => {
  it("reads several bindings", () => {
    expect(parseAttributeBindings("aria-label=a.b;title=c.d")).toEqual([
      { attribute: "aria-label", key: "a.b" },
      { attribute: "title", key: "c.d" },
    ]);
  });

  it("trims blanks", () => {
    expect(parseAttributeBindings(" placeholder = x.y ; ")).toEqual([
      { attribute: "placeholder", key: "x.y" },
    ]);
  });

  it("fills the label of an option group", () => {
    expect(parseAttributeBindings("label=g.h")).toEqual([{ attribute: "label", key: "g.h" }]);
  });

  it("leaves out entries that are malformed or name an attribute that may not be filled", () => {
    expect(parseAttributeBindings("")).toEqual([]);
    expect(parseAttributeBindings("title")).toEqual([]);
    expect(parseAttributeBindings("=key")).toEqual([]);
    expect(parseAttributeBindings("title=")).toEqual([]);
    expect(parseAttributeBindings("onclick=x.y;href=x.y;title=ok.key")).toEqual([
      { attribute: "title", key: "ok.key" },
    ]);
  });
});

describe("parseAttributeBindings and an entry without a separator", () => {
  it("does not read an attribute name out of it", () => {
    expect(parseAttributeBindings("titlex")).toEqual([]);
  });
});
