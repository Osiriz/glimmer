import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../../src/shared/i18n/messages";
import {
  createLoginApi,
  digitsOf,
  formatRemaining,
  isTyped,
  type LoginFailure,
  loginProblemText,
  pinChangeProblem,
} from "./login";

/**
 * Requests that get one answer.
 * @param status the HTTP status
 * @param body the body as text
 * @returns the requests and the `fetch`
 */
function answering(status: number, body: string) {
  const send = vi.fn(async (_input: string, _init?: RequestInit) => new Response(body, { status }));
  return { api: createLoginApi(send), send };
}

describe("the requests of the login window", () => {
  it("go to the login route as JSON", async () => {
    const { api, send } = answering(200, '{"ok":true}');
    expect(await api.logIn("4711")).toEqual({ kind: "ok", value: null });
    expect(send).toHaveBeenCalledWith("login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"action":"login","pin":"4711"}',
    });
    await api.create("ticket", "1234");
    await api.change("4711", "1234");
    await api.logOut();
    expect(send.mock.calls.slice(1).map(([, init]) => JSON.parse(String(init?.body)) as unknown)).toEqual([
      { action: "create", ticket: "ticket", pin: "1234" },
      { action: "change", pin: "4711", newPin: "1234" },
      { action: "logout" },
    ]);
  });

  it("read what the window has to show", async () => {
    const status = answering(200, '{"ok":true,"digits":6,"lockedMs":12}');
    expect(await status.api.status()).toEqual({ kind: "ok", value: { digits: 6, lockedMs: 12 } });
    const fresh = answering(200, '{"ok":true,"digits":null,"lockedMs":0}');
    expect(await fresh.api.status()).toEqual({ kind: "ok", value: { digits: null, lockedMs: 0 } });
    expect(status.send.mock.calls[0]?.[1]?.body).toBe('{"action":"status"}');
    const shown = answering(200, '{"ok":true,"validMs":5}');
    expect(await shown.api.showCode()).toEqual({ kind: "ok", value: 5 });
    expect(shown.send.mock.calls[0]?.[1]?.body).toBe('{"action":"showCode"}');
    const code = answering(200, '{"ok":true,"ticket":"abc"}');
    expect(await code.api.enterCode("123456")).toEqual({ kind: "ok", value: "abc" });
    expect(code.send.mock.calls[0]?.[1]?.body).toBe('{"action":"enterCode","code":"123456"}');
  });

  it("name what went wrong", async () => {
    expect(await answering(429, '{"ok":false,"error":"locked","retryMs":30000}').api.logIn("4711")).toEqual({
      kind: "locked",
      retryMs: 30_000,
    });
    expect(await answering(403, '{"ok":false,"error":"wrongPin"}').api.logIn("4711")).toEqual({
      kind: "failed",
      why: "wrongPin",
    });
    for (const [status, body] of [
      [429, '{"ok":false,"error":"locked"}'],
      [409, '{"ok":false,"error":"busy"}'],
      [502, "<html>"],
      [200, "{}"],
      // A good answer counts only with a good status.
      [500, '{"ok":true}'],
    ] as const)
      expect(await answering(status, body).api.logIn("4711")).toEqual({ kind: "failed", why: "other" });
    const offline = createLoginApi(() => Promise.reject(new Error("offline")));
    expect(await offline.status()).toEqual({ kind: "failed", why: "network" });
  });
});

describe("the texts", () => {
  it("has one of its own for every failure, and the time for a lock", () => {
    const failures: LoginFailure[] = [
      "network",
      "wrongPin",
      "wrongCode",
      "codeExpired",
      "pinExists",
      "noPin",
      "writeFailed",
      "loginRequired",
      "other",
    ];
    const keys = failures.map((why) => loginProblemText({ kind: "failed", why }).key);
    expect(new Set(keys).size).toBe(failures.length);
    for (const key of keys) expect(MESSAGES.en[key]).toBeTruthy();
    expect(loginProblemText({ kind: "locked", retryMs: 61_000 })).toEqual({
      key: "web.login.locked",
      params: { time: "1:01" },
    });
  });

  it.each([
    [600_000, "10:00"],
    [59_001, "1:00"],
    [1, "0:01"],
    [0, "0:00"],
    [-5, "0:00"],
  ])("shows %d ms as %s", (ms, text) => {
    expect(formatRemaining(ms)).toBe(text);
  });
});

describe("the field", () => {
  it("keeps the digits only", () => {
    expect(digitsOf("482 913", 6)).toBe("482913");
    expect(digitsOf("12345678", 4)).toBe("1234");
    expect(digitsOf("abc", 4)).toBe("");
  });

  it("sends what was typed or pasted by itself, not what the browser filled in", () => {
    for (const type of ["insertText", "insertFromPaste", "insertFromDrop", "insertCompositionText"])
      expect(isTyped(type)).toBe(true);
    for (const type of [
      "insertReplacementText",
      "insertFromPasteAsQuotation",
      "deleteContentBackward",
      "",
      undefined,
    ])
      expect(isTyped(type)).toBe(false);
  });
});

it("checks the fields for changing the PIN", () => {
  expect(pinChangeProblem("4711", "123456", "123456")).toBeNull();
  expect(pinChangeProblem("4711", "123456", "123457")).toBe("web.login.repeatDiffers");
  expect(pinChangeProblem("", "123456", "123456")).toBe("web.pin.invalid");
  expect(pinChangeProblem("4711", "123", "123")).toBe("web.pin.invalid");
});
