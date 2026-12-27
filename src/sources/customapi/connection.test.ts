import { describe, expect, it } from "vitest";
import {
  CONNECTION_PATTERN,
  connectionText,
  CUSTOMAPI_ADDRESS_MAX_LENGTH,
  CUSTOMAPI_TOKEN_MAX_LENGTH,
  LoginSchema,
  parseApiAddress,
  readConnection,
} from "./connection";
import type { Connection } from "./connection";

describe("parseApiAddress", () => {
  it.each([
    ["http://192.0.2.1/api?key=a%20b", "http://192.0.2.1/api?key=a%20b"],
    [" api.example.com/v1 ", "http://api.example.com/v1"],
    ["192.0.2.1:8080/x", "http://192.0.2.1:8080/x"],
    ["HTTPS://API.example.com", "https://api.example.com/"],
    // An address inside of the address is not its start.
    ["api.example.com/?next=ftp://x.example", "http://api.example.com/?next=ftp://x.example"],
    ["https://api.example.com/x#part", "https://api.example.com/x"],
    ["http://[2001:db8::1]:81/", "http://[2001:db8::1]:81/"],
  ])("takes %s", (input, address) => {
    expect(parseApiAddress(input, false)).toEqual({ address });
  });

  it.each([
    "",
    "http://",
    "http:/api.example.com",
    "http//api.example.com",
    "https;//api.example.com",
    "192.168.1/api",
    "http://192.168.1",
    "http://10:8080",
    "http://192.168.1.010/",
    "http:///api",
    "ftp://api.example.com",
    "file:///etc/passwd",
    "javascript://x",
    "http://api.example.com/a b",
    "http:\\\\api.example.com",
    "http://user:secret@api.example.com",
    "http://user@api.example.com",
    "http://:secret@api.example.com",
    "xhttp://api.example.com",
    "http://api.example.com:99999",
    `http://api.example.com/${"a".repeat(CUSTOMAPI_ADDRESS_MAX_LENGTH)}`,
    // Within the limit as typed, beyond it once encoded.
    `http://api.example.com/${"ä".repeat(CUSTOMAPI_ADDRESS_MAX_LENGTH - 100)}`,
  ])("refuses %s", (input) => {
    expect(parseApiAddress(input, true)).toEqual({ problem: "invalid" });
  });

  it.each(["http://api.example.com/http//x", "http://api.example.com/http://192.168.1/"])(
    "does not take a part of the path for the host: %s",
    (input) => {
      expect(parseApiAddress(input, true)).toEqual({ address: input });
    },
  );

  it.each(["http://169.254.169.254/latest", "http://2852039166/", "http://[fe80::1]/"])(
    "never asks the link-local address %s",
    (input) => {
      expect(parseApiAddress(input, true)).toEqual({ problem: "refused" });
    },
  );

  it.each(["localhost:3000", "http://127.0.0.1/", "http://0x7f.1/", "http://[::1]/", "http://0.0.0.0/"])(
    "asks this machine only where it is allowed: %s",
    (input) => {
      expect(parseApiAddress(input, true)).toHaveProperty("address");
      expect(parseApiAddress(input, false)).toEqual({ problem: "refused" });
    },
  );
});

const header = (name: string, value: string): boolean =>
  LoginSchema.safeParse({ type: "header", name, value }).success;

describe("LoginSchema", () => {
  it("takes a header with a token", () => {
    expect(header("X-API-Key", "abc")).toBe(true);
    expect(header("Authorization", "Bearer abc.def")).toBe(true);
    // Names that only contain a reserved one.
    expect(header("Accept-Version", "2")).toBe(true);
    expect(header("X-Host", "x")).toBe(true);
    expect(header("X-API-Key", "a".repeat(CUSTOMAPI_TOKEN_MAX_LENGTH))).toBe(true);
  });

  it.each([
    ["Host", "x"],
    ["content-length", "5"],
    ["Transfer-Encoding", "chunked"],
    ["Proxy-Authorization", "x"],
    ["Sec-Fetch-Mode", "x"],
    ["", "x"],
    ["X Key", "x"],
    ["X-Key:", "x"],
    ["X-Key\r\nHost", "x"],
    ["X-Key", ""],
    ["X-Key", " x"],
    ["X-Key", "x\r\nHost: y"],
    ["X-Key", "ä"],
    ["X-Key", "a".repeat(CUSTOMAPI_TOKEN_MAX_LENGTH + 1)],
  ])("refuses the header %j with %j", (name, value) => {
    expect(header(name, value)).toBe(false);
  });
});

describe("the stored connection", () => {
  const connection: Connection = {
    address: "http://192.0.2.1/api",
    login: { type: "header", name: "X-API-Key", value: 'a"b\\c' },
  };

  it("is read as it was written", () => {
    const text = connectionText(connection);
    expect(text).toMatch(CONNECTION_PATTERN);
    expect(readConnection(text, false)).toEqual(connection);
    expect(`x${text}`).not.toMatch(CONNECTION_PATTERN);
    expect(`${text}x`).not.toMatch(CONNECTION_PATTERN);
  });

  it("matches the pattern at its longest", () => {
    const longest: Connection = {
      address: `http://192.0.2.1/${"a".repeat(CUSTOMAPI_ADDRESS_MAX_LENGTH - 17)}`,
      login: { type: "header", name: "X".repeat(64), value: '"'.repeat(CUSTOMAPI_TOKEN_MAX_LENGTH) },
    };
    expect(connectionText(longest)).toMatch(CONNECTION_PATTERN);
    expect(readConnection(connectionText(longest), false)).toEqual(longest);
  });

  it("tells an address that may not be asked from a damaged record", () => {
    const own = '{"address":"http://127.0.0.1/","login":{"type":"none"}}';
    expect(readConnection(own, false)).toBe("refused");
    expect(readConnection(own, true)).toMatchObject({ address: "http://127.0.0.1/" });
  });

  it.each([
    "",
    "{",
    "null",
    '{"address":"http://192.0.2.1/"}',
    '{"address":"http://192.0.2.1/","login":{"type":"other"}}',
    '{"address":"ftp://192.0.2.1/","login":{"type":"none"}}',
    '{"address":"http://192.0.2.1/","login":{"type":"basic","user":"a:b","password":"x"}}',
  ])("is not used when it is damaged: %s", (text) => {
    expect(readConnection(text, false)).toBe("damaged");
  });
});
