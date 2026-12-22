import { expect, it } from "vitest";
import { checkWebsite } from "./check";

it.each(["http://example.com/", " https://example.com/ "])("takes the address %j", (url) => {
  expect(checkWebsite(url)).toEqual({ ok: true, patch: { websiteUrl: url.trim() }, secrets: [] });
});

it.each(["", "  ", "not a url", "ftp://example.com"])("refuses %j", (url) => {
  expect(checkWebsite(url)).toEqual({ ok: false, errors: { websiteUrl: "website.enterFullUrl" } });
});
