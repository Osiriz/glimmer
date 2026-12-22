import { describe, expect, it } from "vitest";
import { coverUrl, isAllowedImageUrl } from "./images";

const GOOD = "https://avatars.steamstatic.com/abc_medium.jpg";

describe("isAllowedImageUrl", () => {
  it("allows https on Steam's static CDN hosts only", () => {
    expect(isAllowedImageUrl(GOOD)).toBe(true);
    expect(isAllowedImageUrl("https://cdn.cloudflare.steamstatic.com/steam/apps/1/header.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://steamstatic.com/a.jpg")).toBe(true);
  });

  it("rejects other hosts, look-alikes, http and garbage", () => {
    expect(isAllowedImageUrl("https://evil.example/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://steamstatic.com.evil.example/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://notsteamstatic.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("http://avatars.steamstatic.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("not a url")).toBe(false);
  });
});

describe("coverUrl", () => {
  it("points at the header image on the Steam CDN", () => {
    expect(coverUrl(730)).toBe("https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg");
    expect(isAllowedImageUrl(coverUrl(730))).toBe(true);
  });
});
