import { describe, expect, it } from "vitest";
import { parseServerEnv, SERVER_ENV_NAMES } from "./env";

/**
 * Parse and expect success.
 * @param env the environment
 * @returns the configuration
 */
function config(env: Record<string, string | undefined>) {
  const result = parseServerEnv(env);
  if (!result.ok) throw new Error(`unexpected invalid: ${result.invalid.join(",")}`);
  return result.config;
}

/**
 * Parse and expect failure.
 * @param env the environment
 * @returns the names of the invalid variables
 */
function invalid(env: Record<string, string | undefined>): readonly string[] {
  const result = parseServerEnv(env);
  if (result.ok) throw new Error("unexpected success");
  return result.invalid;
}

describe("parseServerEnv", () => {
  it("gives the container defaults for an empty environment", () => {
    expect(config({})).toEqual({
      PORT: 8080,
      BIND_ADDRESS: "0.0.0.0",
      LOG_LEVEL: "info",
      DATA_DIR: "/data",
      LANG: "en",
      DISPLAY_PATH: "/dev/ttyACM0",
      RESET_ON_STARTUP: true,
      SERIAL_RTSCTS: "auto",
      HOST_NETWORK: false,
      ALLOWED_HOSTS: [],
      BASE_PATH: "",
      TRUST_PROXY: false,
    });
  });

  it("treats empty and blank variables as not set", () => {
    expect(config({ PORT: "", LOG_LEVEL: "   ", TZ: "" })).toMatchObject({ PORT: 8080, LOG_LEVEL: "info" });
    expect(config({ TZ: "" }).TZ).toBeUndefined();
  });

  it("ignores variables it does not know", () => {
    expect(config({ PATH: "/usr/bin", HOME: "/home/glimmer" })).toEqual(config({}));
  });

  it("reads every variable", () => {
    expect(
      config({
        PORT: "9000",
        BIND_ADDRESS: "127.0.0.1",
        LOG_LEVEL: "debug",
        DATA_DIR: "/srv/glimmer",
        LANG: "de_DE.UTF-8",
        TZ: "Europe/Berlin",
        DISPLAY_PATH: "/dev/serial/by-id/usb-1a86_USB35INCHIPSV2-if00",
        RESET_ON_STARTUP: "false",
        SERIAL_RTSCTS: "off",
        HOST_NETWORK: "1",
        ALLOWED_HOSTS: " Glimmer.Local, ,proxy.example.org,[::1]",
        PUBLIC_URL: "https://glimmer.example.org/",
        BASE_PATH: "/glimmer/",
        TRUST_PROXY: "TRUE",
        SECRET_KEY_FILE: "/run/secrets/glimmer_key",
      }),
    ).toEqual({
      PORT: 9000,
      BIND_ADDRESS: "127.0.0.1",
      LOG_LEVEL: "debug",
      DATA_DIR: "/srv/glimmer",
      LANG: "de",
      TZ: "Europe/Berlin",
      DISPLAY_PATH: "/dev/serial/by-id/usb-1a86_USB35INCHIPSV2-if00",
      RESET_ON_STARTUP: false,
      SERIAL_RTSCTS: "off",
      HOST_NETWORK: true,
      ALLOWED_HOSTS: ["glimmer.local", "proxy.example.org", "[::1]"],
      PUBLIC_URL: "https://glimmer.example.org",
      BASE_PATH: "/glimmer",
      TRUST_PROXY: true,
      SECRET_KEY_FILE: "/run/secrets/glimmer_key",
    });
  });

  it.each([
    ["de_DE.UTF-8", "de"],
    ["fr", "fr"],
    ["es_MX.UTF-8", "es"],
    ["EN_us", "en"],
    ["C.UTF-8", "en"],
    ["POSIX", "en"],
    ["it_IT.UTF-8", "en"],
  ])("reads the language of the container from LANG=%s as %s, and never refuses it", (value, language) => {
    expect(config({ LANG: value }).LANG).toBe(language);
  });

  it("no longer reads UI_LANGUAGE (the page's language is a choice in the page)", () => {
    expect(config({ UI_LANGUAGE: "de" }).LANG).toBe("en");
  });

  it("accepts the four flag spellings in any case", () => {
    expect(config({ HOST_NETWORK: "True" }).HOST_NETWORK).toBe(true);
    expect(config({ HOST_NETWORK: "1" }).HOST_NETWORK).toBe(true);
    expect(config({ HOST_NETWORK: " false " }).HOST_NETWORK).toBe(false);
    expect(config({ HOST_NETWORK: "0" }).HOST_NETWORK).toBe(false);
  });

  it("accepts a base path of only slashes as none", () => {
    expect(config({ BASE_PATH: "/" }).BASE_PATH).toBe("");
    expect(config({ BASE_PATH: "/a/b" }).BASE_PATH).toBe("/a/b");
  });

  it("names every wrong variable once, sorted, without values", () => {
    const names = invalid({
      PORT: "99999",
      LOG_LEVEL: "verbose",
      SERIAL_RTSCTS: "yes",
      HOST_NETWORK: "maybe",
      TRUST_PROXY: "secret-value",
    });
    expect(names).toEqual(["HOST_NETWORK", "LOG_LEVEL", "PORT", "SERIAL_RTSCTS", "TRUST_PROXY"]);
    expect(names.join(" ")).not.toContain("secret-value");
  });

  it.each([
    ["PORT", "0"],
    ["BIND_ADDRESS", "localhost"],
    ["PORT", "80.5"],
    ["PORT", "http"],
    ["ALLOWED_HOSTS", "good.example,bad host"],
    ["ALLOWED_HOSTS", "evil.example/path"],
    ["BASE_PATH", "glimmer"],
    ["BASE_PATH", "/a b"],
    ["BASE_PATH", "/../x?"],
    ["PUBLIC_URL", "ftp://glimmer.example.org"],
    ["PUBLIC_URL", "https://user:pass@glimmer.example.org"],
    ["PUBLIC_URL", "https://glimmer.example.org/sub"],
    ["PUBLIC_URL", "not a url"],
    ["DISPLAY_PATH", "ttyACM0"],
    ["DISPLAY_PATH", "simulated:10"],
  ])("refuses %s=%s", (name, value) => {
    expect(invalid({ [name]: value })).toEqual([name]);
  });

  it("trims the text variables", () => {
    expect(
      config({
        DATA_DIR: "  /srv/glimmer  ",
        LANG: " de_DE.UTF-8 ",
        TZ: " Europe/Berlin ",
        DISPLAY_PATH: " /dev/ttyACM1 ",
        BASE_PATH: " /glimmer ",
        SECRET_KEY_FILE: " /run/secrets/key ",
      }),
    ).toMatchObject({
      DATA_DIR: "/srv/glimmer",
      LANG: "de",
      TZ: "Europe/Berlin",
      DISPLAY_PATH: "/dev/ttyACM1",
      BASE_PATH: "/glimmer",
      SECRET_KEY_FILE: "/run/secrets/key",
    });
  });

  it.each(["debug", "info", "notice", "warn", "error"])("accepts LOG_LEVEL=%s", (value) => {
    expect(config({ LOG_LEVEL: value }).LOG_LEVEL).toBe(value);
  });

  it.each(["auto", "on", "off"])("accepts SERIAL_RTSCTS=%s", (value) => {
    expect(config({ SERIAL_RTSCTS: value }).SERIAL_RTSCTS).toBe(value);
  });

  it("removes every trailing slash of the base path, and demands it starts at the beginning", () => {
    expect(config({ BASE_PATH: "/a//" }).BASE_PATH).toBe("/a");
    expect(invalid({ BASE_PATH: "x/a" })).toEqual(["BASE_PATH"]);
  });

  it("accepts a public URL with http or https, and nothing that only looks like them", () => {
    expect(config({ PUBLIC_URL: "http://glimmer.local:8080" }).PUBLIC_URL).toBe("http://glimmer.local:8080");
    expect(config({ PUBLIC_URL: "https://glimmer.example.org" }).PUBLIC_URL).toBe(
      "https://glimmer.example.org",
    );
    expect(invalid({ PUBLIC_URL: "httpx://glimmer.example.org" })).toEqual(["PUBLIC_URL"]);
    expect(invalid({ PUBLIC_URL: "xhttps://glimmer.example.org" })).toEqual(["PUBLIC_URL"]);
    // A slash at the end gives these a path like a web address has.
    expect(invalid({ PUBLIC_URL: "httpx://glimmer.example.org/" })).toEqual(["PUBLIC_URL"]);
    expect(invalid({ PUBLIC_URL: "xhttps://glimmer.example.org/" })).toEqual(["PUBLIC_URL"]);
  });

  it("refuses a public URL with only a user name or only a password", () => {
    expect(invalid({ PUBLIC_URL: "https://user@glimmer.example.org" })).toEqual(["PUBLIC_URL"]);
    expect(invalid({ PUBLIC_URL: "https://:secret@glimmer.example.org" })).toEqual(["PUBLIC_URL"]);
  });

  it("lists the names it reads", () => {
    expect(SERVER_ENV_NAMES).toContain("PORT");
    expect(SERVER_ENV_NAMES).toContain("SECRET_KEY_FILE");
    expect(SERVER_ENV_NAMES).toHaveLength(15);
  });
});
