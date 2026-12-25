import { describe, expect, it } from "vitest";
import { basicAuthHeader } from "./basicAuth";

describe("basicAuthHeader", () => {
  it("encodes the UTF-8 bytes of user:password", () => {
    expect(basicAuthHeader("admin:pw")).toBe(`Basic ${btoa("admin:pw")}`);
    expect(basicAuthHeader("ä:ö")).toBe(`Basic ${Buffer.from("ä:ö", "utf8").toString("base64")}`);
  });
});
