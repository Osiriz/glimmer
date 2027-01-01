import { describe, expect, it } from "vitest";
import {
  CONNECTION_PATTERN,
  connectionText,
  CUSTOMAPI_ADDRESS_MAX_LENGTH,
  CUSTOMAPI_TOKEN_MAX_LENGTH,
  LoginSchema,
  hasTokenPlace,
  loginKind,
  parseApiAddress,
  readConnection,
  requestAddress,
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
    // Too long as typed, although what is behind the # is not sent.
    `http://api.example.com/#${"a".repeat(CUSTOMAPI_ADDRESS_MAX_LENGTH)}`,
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

// As it is stored: checking an address encodes the braces in its path, but not in its query.
const stored = (typed: string): string => {
  const checked = parseApiAddress(typed, false);
  return "address" in checked ? checked.address : checked.problem;
};

const asked = (typed: string, value: string): string =>
  requestAddress({ address: stored(typed), login: { type: "address", value } });

describe("a token in the address", () => {
  it("goes where the address says", () => {
    expect(stored("api.example.com/bot{token}/x?a={token}")).toBe(
      "http://api.example.com/bot%7Btoken%7D/x?a={token}",
    );
    expect(asked("api.example.com/bot{token}/x?a={token}", "abc")).toBe(
      "http://api.example.com/botabc/x?a=abc",
    );
    expect(asked("https://api.example.com:81/?a={Token}&b=%7Btoken%7D", "abc")).toBe(
      "https://api.example.com:81/?a=abc&b=abc",
    );
  });

  it("is encoded, but for a colon, and cannot change the rest of the address", () => {
    expect(asked("api.example.com/bot{token}/getMe", "123:Ab-c_d")).toBe(
      "http://api.example.com/bot123:Ab-c_d/getMe",
    );
    expect(asked("api.example.com/{token}?a=1", "a/b?c&d#e f%3A+")).toBe(
      "http://api.example.com/a%2Fb%3Fc%26d%23e%20f%253A%2B?a=1",
    );
    // What a replacement text could mean is not looked at.
    expect(asked("api.example.com/?a={token}", "$&$1")).toBe("http://api.example.com/?a=%24%26%241");
  });

  it("changes nothing for another login: braces of an address stay", () => {
    const address = stored("api.example.com/{token}?a={token}");
    expect(requestAddress({ address, login: { type: "none" } })).toBe(address);
  });

  it("has its place in the path or the query, never in the host", () => {
    expect(hasTokenPlace("http://api.example.com/%7Btoken%7D")).toBe(true);
    expect(hasTokenPlace("http://api.example.com/?a={token}")).toBe(true);
    expect(hasTokenPlace("http://api.example.com/?a={tokens}")).toBe(false);
    expect(hasTokenPlace("http://{token}.example.com/?a={token}")).toBe(false);
  });

  it("is stored with its address, and damaged without a place in it", () => {
    const connection: Connection = {
      address: "http://192.0.2.1/?a={token}",
      login: { type: "address", value: "a:b" },
    };
    const text = connectionText(connection);
    expect(text).toMatch(CONNECTION_PATTERN);
    expect(readConnection(text, false)).toEqual(connection);
    expect(readConnection(text.replace("{token}", "x"), false)).toBe("damaged");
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

it("tells the kind of a login without a value", () => {
  expect(loginKind({ type: "header", name: "X-API-Key", value: "secret" })).toEqual({
    type: "header",
    name: "X-API-Key",
  });
  expect(loginKind({ type: "basic", user: "me", password: "secret" })).toEqual({ type: "basic" });
});
