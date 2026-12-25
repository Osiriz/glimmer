import { describe, expect, it, vi } from "vitest";
import { saveEnteredLogin } from "./basicLogin";

/**
 * Minimal stand-in for an input.
 * @param value what is typed
 * @returns the input
 */
const input = (value: string) => ({
  value,
  focus: vi.fn(),
  reportValidity: vi.fn(),
  setCustomValidity: vi.fn(),
});

/**
 * A form with a login.
 * @param user what is typed as the user name
 * @param password what is typed as the password
 * @returns the form
 */
const form = (user: string, password: string) => ({
  user: input(user),
  password: input(password),
  userInvalid: "bad user",
  passwordInvalid: "bad password",
  save: vi.fn(() => Promise.resolve()),
  setStatus: vi.fn(),
});

describe("saveEnteredLogin", () => {
  it("keeps the stored login when both fields are empty", async () => {
    const login = form("  ", "");
    expect(await saveEnteredLogin(login)).toBe(true);
    expect(login.save).not.toHaveBeenCalled();
    // An earlier complaint is gone.
    expect(login.user.setCustomValidity).toHaveBeenLastCalledWith("");
    expect(login.password.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("stores the login, the password as typed, and forgets it in the fields", async () => {
    const login = form(" admin ", " p w ");
    expect(await saveEnteredLogin(login)).toBe(true);
    expect(login.save).toHaveBeenCalledWith("admin", " p w ");
    expect([login.user.value, login.password.value]).toEqual(["", ""]);
  });

  it.each([
    ["user", "ad:min", "pw", "bad user"],
    ["user", "", "pw", "bad user"],
    ["password", "admin", "", "bad password"],
    ["password", "admin", "a\nb", "bad password"],
  ] as const)("marks the %s of %j / %j", async (field, user, password, text) => {
    const login = form(user, password);
    expect(await saveEnteredLogin(login)).toBe(false);
    expect(login.save).not.toHaveBeenCalled();
    expect(login[field].setCustomValidity).toHaveBeenLastCalledWith(text);
    expect(login[field].reportValidity).toHaveBeenCalledTimes(1);
    expect(login[field].focus).toHaveBeenCalledTimes(1);
  });

  it("shows why it could not be stored and keeps what was typed", async () => {
    const login = form("admin", "pw");
    login.save.mockRejectedValue(new Error("no encryption"));
    expect(await saveEnteredLogin(login)).toBe(false);
    expect(login.setStatus).toHaveBeenCalledWith(expect.stringContaining("no encryption"));
    expect([login.user.value, login.password.value]).toEqual(["admin", "pw"]);
  });
});
