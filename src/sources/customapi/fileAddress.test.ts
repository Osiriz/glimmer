import { describe, expect, it } from "vitest";
import { divideAddress, fileAddress, placesOf, withoutPrivate } from "./fileAddress";
import type { DividedAddress, FileAddress } from "./fileAddress";

const KEY = "a1B2c3D4e5F6g7H8i9J0k1L2m3";

/**
 * The address as it goes into a file when the user changes nothing.
 * @param typed the address
 * @param hasToken whether the login is a token in the address
 * @returns the address and its placeholders
 */
function usual(typed: string, hasToken = false): FileAddress {
  const divided = divideAddress(typed, hasToken) as DividedAddress;
  return fileAddress(divided, new Set(divided.parts.flatMap((part, at) => (part.isPrivate ? [at] : []))));
}

describe("the address of a file", () => {
  it.each([
    ["https://api.example.com/v1/status", "https://api.example.com/v1/status", []],
    [
      "https://api.example.com/v1?city=London&key=abc",
      "https://api.example.com/v1?city={city}&key={key}",
      ["city", "key"],
    ],
    // Twice the same name, and one that is no name.
    [
      "https://example.com/?a=1&a=2&%3F=3",
      "https://example.com/?a={a}&a={a2}&%3F={value}",
      ["a", "a2", "value"],
    ],
    // A name the address has already, in either spelling, and the one that is kept for the token.
    ["https://example.com/{city}?city=1", "https://example.com/%7Bcity%7D?city={city2}", ["city2"]],
    ["https://example.com/?token=1", "https://example.com/?token={token2}", ["token2"]],
    // Without a name, with a key as its name, and empty.
    [`https://example.com/?abc&${KEY}=1&x=`, "https://example.com/?{value}&{value2}&x=", ["value", "value2"]],
    [`https://example.com/hook/${KEY}/data`, "https://example.com/hook/{part}/data", ["part"]],
    ["https://example.com/users/12345678", "https://example.com/users/{part}", ["part"]],
    ["https://example.com/me@example.org", "https://example.com/{part}", ["part"]],
    ["https://example.com/0f8fad5b-d9cb-469f", "https://example.com/{part}", ["part"]],
    ["https://example.com/abcdefghijKLMNOPQRST", "https://example.com/{part}", ["part"]],
    ["http://192.168.1.10:8080/api", "http://{host}:8080/api", ["host"]],
    ["http://[fd00::1]/api", "http://{host}/api", ["host"]],
    ["http://nas/api", "http://{host}/api", ["host"]],
    ["http://nas.lan/api", "http://{host}/api", ["host"]],
    ["http://nas.localdomain/api", "http://{host}/api", ["host"]],
    ["https://my-home.duckdns.org/api", "https://{host}/api", ["host"]],
    ["http://nas.fritz.box/api", "http://{host}/api", ["host"]],
    [`https://${KEY.toLowerCase()}.example.com/api`, "https://{host}/api", ["host"]],
    ["http://localhost:3000/api", "http://{host}:3000/api", ["host"]],
    // Names and numbers that only look a bit like private ones.
    ["https://1.example.b2/v12345678/12345678v", "https://1.example.b2/v12345678/12345678v", []],
    ["https://example.com/abcdefghijklmnopqrst", "https://example.com/abcdefghijklmnopqrst", []],
    ["https://example.com/ABCDEFGHIJKLMNOPQRST", "https://example.com/ABCDEFGHIJKLMNOPQRST", []],
    ["https://example.com/1234-5678-9012-3456", "https://example.com/1234-5678-9012-3456", []],
    ["https://example.com/abcdefgh1234567x", "https://example.com/{part}", ["part"]],
    // Nothing in front of the "=", the same name three times, and a very long one.
    ["https://example.com/?=abc", "https://example.com/?={value}", ["value"]],
    ["https://example.com/?a=1&a=2&a=3", "https://example.com/?a={a}&a={a2}&a={a3}", ["a", "a2", "a3"]],
    [
      `https://example.com/?${"n".repeat(31)}=1`,
      `https://example.com/?${"n".repeat(31)}={${"n".repeat(30)}}`,
      ["n".repeat(30)],
    ],
  ])("hides what may be private: %s", (typed, address, placeholders) => {
    expect(usual(typed)).toEqual({ address, placeholders });
  });

  it("has the place of the token, never the token", () => {
    const address = "https://example.com/?key={token}";
    for (const typed of ["https://example.com/?key=abc", address, "https://example.com/?key=%7BToken%7D"]) {
      expect(usual(typed, true)).toEqual({ address, placeholders: [] });
    }
    expect(usual(`https://example.com/bot{token}/me`, true).address).toBe(
      "https://example.com/bot{token}/me",
    );
  });

  it("shows and hides each part on its own", () => {
    const divided = divideAddress("https://example.com/home?city=London", false) as DividedAddress;
    expect(divided.parts.map(({ name, text }) => [name, text])).toEqual([
      ["host", "example.com"],
      ["part", "home"],
      ["city", "London"],
    ]);
    expect(fileAddress(divided, new Set()).address).toBe("https://example.com/home?city=London");
    expect(fileAddress(divided, new Set([0, 1])).address).toBe("https://{host}/{part}?city=London");
  });

  it("calls a part of the query without a name a value", () => {
    const divided = divideAddress("https://example.com/?abc", false) as DividedAddress;
    expect(divided.parts.at(-1)).toMatchObject({ name: "value", text: "abc" });
  });

  it("is none for something else, and leaves out what is behind a #", () => {
    expect(divideAddress("nothing at all", false)).toBeNull();
    expect(divideAddress("https://user:secret@example.com/", false)).toBeNull();
    expect(usual("https://example.com/#secret").address).toBe("https://example.com/");
  });
});

it("finds the placeholders that are still to be filled in, in any spelling", () => {
  expect(placesOf("https://x/%7Bpart%7D?city={City}&q={status}", ["part", "city", "key"])).toEqual([
    "part",
    "city",
  ]);
});

describe("a text without what may be private", () => {
  it.each([
    ["Rinse, 12 min", "Rinse, 12 min"],
    ["2026-12-28T15:45:58.789Z", "2026-12-28T15:45:58.789Z"],
    ["https://example.com/docs", "https://example.com/docs"],
    // Stays as it is written, but for what is behind a #.
    ["https://example.com", "https://example.com"],
    [`https://example.com/cb#access_token=${KEY}`, "https://example.com/cb"],
    ["next: https://example.com/?page=2.", "next: https://example.com/?page={page}."],
    ["(http://192.168.1.10/a) and more", "(http://{host}/a) and more"],
    ["https://user:secret@example.com/a", "{address}"],
    [`key ${KEY}!`, "key {key}!"],
    [`eyJ.${KEY}.x`, "{key}"],
    ["rtsp://user:secret@192.168.1.10:554/live, ok", "{address}, ok"],
    ["admin:secret@nas or me@example.org.", "{login} or {mail}."],
    ["me@mail.example.org", "{mail}"],
    ["00:11:22:33:44:55", "{mac}"],
    ["at 192.168.1.10:8080, 10.0.0.1.", "at {ip}:8080, {ip}."],
    ["fd00::1 and ::1 and 2001:db8:0:0:0:0:0:1", "{ip} and {ip} and {ip}"],
    ["AA:bb:cc:dd:ee:0f, aa-bb-cc-dd-ee-0f", "{mac}, {mac}"],
    ["0f8fad5b-d9cb-469f-a165-70867728950e", "{key}"],
    ["tower.local, my.nas.fritz.box and a.duckdns.org", "{host}, {host} and {host}"],
    // Times, versions, names of things and long words stay.
    ["15:45:58 (0:12), 2026-12-28T15:45:58+01:00", "15:45:58 (0:12), 2026-12-28T15:45:58+01:00"],
    ["1.2.3, 300.1.1.1, a::b::c, std::max", "1.2.3, 300.1.1.1, a::b::c, std::max"],
    ["sensor.living_room_temperature_2, zone.home", "sensor.living_room_temperature_2, zone.home"],
  ])("%s", (text, result) => {
    expect(withoutPrivate(text)).toBe(result);
  });
});
