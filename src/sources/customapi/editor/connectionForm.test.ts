import { describe, expect, it } from "vitest";
import { readConnection } from "../connection";
import {
  checkConnection,
  connectionToSend,
  LOGIN_FIELDS,
  loginView,
  NO_CONNECTION,
  sendsLoginOpenly,
} from "./connectionForm";
import type { TypedConnection } from "./connectionForm";

const TYPED: TypedConnection = {
  address: "http://192.168.1.20/status",
  login: "none",
  user: "",
  password: "",
  header: "",
  token: "",
};

/**
 * What is stored for the typed fields.
 * @param changes what differs from an address without a login
 * @returns the connection as the main process reads it, or the wrong fields
 */
function check(changes: Partial<TypedConnection>): unknown {
  const checked = checkConnection({ ...TYPED, ...changes }, false);
  return checked.ok ? readConnection(checked.text, false) : checked.errors;
}

describe("LOGIN_FIELDS", () => {
  it("has the fields each kind of login needs", () => {
    expect(LOGIN_FIELDS).toEqual({
      none: [],
      basic: ["user", "password"],
      header: ["header", "token"],
      address: ["token"],
    });
  });
});

describe("checkConnection", () => {
  it("accepts every kind of login", () => {
    expect(check({})).toEqual({ address: TYPED.address, login: { type: "none" } });
    expect(check({ login: "basic", user: "me", password: " p " })).toMatchObject({
      login: { type: "basic", user: "me", password: " p " },
    });
    expect(check({ login: "header", header: " X-API-Key ", token: " secret " })).toMatchObject({
      login: { type: "header", name: "X-API-Key", value: "secret" },
    });
  });

  it("wants a place for a token in the address, and takes the token also as copied from one", () => {
    const address = "https://api.example.com/?key={token}";
    const login = { type: "address", value: "abc:def" };
    expect(check({ address, login: "address", token: " abc:def " })).toEqual({ address, login });
    expect(check({ address, login: "address", token: "abc%3Adef" })).toEqual({ address, login });
    // In a header it is sent as it is.
    expect(check({ login: "header", header: "X-Key", token: "abc%3Adef" })).toMatchObject({
      login: { value: "abc%3Adef" },
    });
    expect(check({ login: "address", token: "" })).toEqual({
      address: "customapi.tokenPlaceMissing",
      token: "customapi.tokenInvalid",
    });
    expect(check({ address: "ftp://x/{token}", login: "address", token: "x" })).toEqual({
      address: "customapi.addressInvalid",
    });
  });

  it("ignores the fields of another kind of login", () => {
    expect(check({ user: "a:b", header: "no name", token: "" })).toMatchObject({ login: { type: "none" } });
  });

  it("names every wrong field", () => {
    expect(check({ address: "ftp://x" })).toEqual({ address: "customapi.addressInvalid" });
    expect(check({ address: "http://127.0.0.1/" })).toEqual({ address: "customapi.addressRefused" });
    expect(check({ address: "", login: "basic", user: "a:b" })).toEqual({
      address: "customapi.addressInvalid",
      user: "customapi.userInvalid",
      password: "customapi.passwordInvalid",
    });
    expect(check({ login: "header", header: "no name", token: "" })).toEqual({
      header: "customapi.headerInvalid",
      token: "customapi.tokenInvalid",
    });
  });

  it("allows the own machine only where nobody else can type an address", () => {
    const own = { ...TYPED, address: "http://localhost:8099/" };
    expect(checkConnection(own, true).ok).toBe(true);
    expect(checkConnection(own, false).ok).toBe(false);
  });
});

describe("sendsLoginOpenly", () => {
  it.each([
    ["http://192.0.2.1/api", true],
    ["192.0.2.1/api", true],
    ["https://192.0.2.1/api", false],
    ["http://localhost:8080/", false],
    ["http://127.0.0.1/", false],
    ["", false],
    ["ftp://192.0.2.1/", false],
  ])("a login at %j: %s", (address, expected) => {
    expect(sendsLoginOpenly(address, "basic")).toBe(expected);
    expect(sendsLoginOpenly(address, "header")).toBe(expected);
    expect(sendsLoginOpenly(address, "address")).toBe(expected);
    expect(sendsLoginOpenly(address, "none")).toBe(false);
  });
});

describe("connectionToSend", () => {
  it("keeps the stored address when none is typed, else checks what is typed", () => {
    const empty = { ...TYPED, address: "" };
    expect(connectionToSend(empty, true, false)).toEqual({ ok: true, text: null });
    expect(connectionToSend({ ...TYPED, address: "  " }, true, false)).toEqual({ ok: true, text: null });
    expect(connectionToSend(empty, false, false)).toMatchObject({ ok: false });
    const address = "http://192.0.2.1/";
    expect(connectionToSend({ ...TYPED, address }, true, false)).toMatchObject({ ok: true });
    expect(connectionToSend({ ...TYPED, address: "http://127.0.0.1/" }, true, false)).toMatchObject({
      ok: false,
    });
  });
});

describe("loginView", () => {
  it("shows a login only for a typed address", () => {
    expect(loginView(" ", "basic", true)).toEqual({ enabled: false, first: "unchanged", fields: [] });
    expect(loginView("", "none", false)).toEqual({ enabled: false, first: "none", fields: [] });
    expect(loginView("x", "basic", true)).toEqual({
      enabled: true,
      first: "none",
      fields: ["user", "password"],
    });
  });
});

it("starts with nothing typed and no login", () => {
  expect(NO_CONNECTION).toEqual({
    typed: { address: "", login: "none", user: "", password: "", header: "", token: "" },
    places: [],
    isFromFile: false,
  });
});
