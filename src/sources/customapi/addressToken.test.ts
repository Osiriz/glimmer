import { describe, expect, it } from "vitest";
import { decodedToken, findToken } from "./addressToken";

const BOT_KEY = `123456:${"Ab-3_".repeat(7)}`;
const HEX = "0123456789abcdef".repeat(2);

describe("decodedToken", () => {
  it.each([
    ["abc%3Adef", "abc:def"],
    ["a%2Fb%3d", "a/b="],
    ["plain", "plain"],
    // Not from an address: a percent sign of its own, or a character an address would have encoded.
    ["50%off", "50%off"],
    ["a%3A b", "a%3A b"],
    ["a%3A%", "a%3A%"],
    ["%FF", "%FF"],
  ])("%s is %s", (token, expected) => {
    expect(decodedToken(token)).toBe(expected);
  });
});

describe("findToken", () => {
  it.each([
    [
      "https://api.example.com/v1?q=x&key=abc&lang=en",
      "https://api.example.com/v1?q=x&key={token}&lang=en",
      "abc",
    ],
    ["api.example.com/?api_key=a%2Fb", "http://api.example.com/?api_key={token}", "a/b"],
    ["https://api.example.com/?appid=abc#x", "https://api.example.com/?appid={token}", "abc"],
    ["https://api.example.com/?access-token=abc", "https://api.example.com/?access-token={token}", "abc"],
    [`https://api.example.com/bot${BOT_KEY}/getMe`, "https://api.example.com/bot{token}/getMe", BOT_KEY],
    [
      "https://api.example.com/?subscription-key=abc",
      "https://api.example.com/?subscription-key={token}",
      "abc",
    ],
    ["https://api.example.com/?user=me&pwd=abc", "https://api.example.com/?user=me&pwd={token}", "abc"],
    [
      `https://api.example.com/${"k7f3q".repeat(5)}/x`,
      "https://api.example.com/{token}/x",
      "k7f3q".repeat(5),
    ],
    [`https://api.example.com/hook/${HEX}`, "https://api.example.com/hook/{token}", HEX],
    [
      `https://api.example.com/${"aB3".repeat(8)}/x?q=1`,
      "https://api.example.com/{token}/x?q=1",
      "aB3".repeat(8),
    ],
  ])("finds the key of %s", (typed, address, value) => {
    expect(findToken(typed)).toEqual({ address, value });
  });

  it.each([
    "",
    "ftp://api.example.com/?key=abc",
    "https://api.example.com",
    "https://api.example.com/?keyword=abc&q=key&key=",
    "https://api.example.com/?key={token}",
    "https://api.example.com/?key=%C3%A4",
    "https://api.example.com/status/my-long-page-name-of-2024-report",
    "https://api.example.com/livingroomtemperaturesensor12/x",
    `https://${"a1".repeat(20)}.example.com/`,
    `https://api.example.com/bot123:short/`,
  ])("finds none in %j", (typed) => {
    expect(findToken(typed)).toBeNull();
  });
});
