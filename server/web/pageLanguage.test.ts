import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../src/shared/i18n/languages";
import { LANGUAGE_STORAGE_KEY, pageLanguage, readLanguagePreference } from "./pageLanguage";

describe("readLanguagePreference", () => {
  it.each(["system", ...LANGUAGES])("reads %s", (value) => {
    expect(readLanguagePreference(value)).toBe(value);
  });

  it.each([null, "", "klingon", "DE", " de"])("counts %j as the system language", (value) => {
    expect(readLanguagePreference(value)).toBe("system");
  });
});

describe("LANGUAGE_STORAGE_KEY", () => {
  it("stays the key under which browsers already saved their choice", () => {
    expect(LANGUAGE_STORAGE_KEY).toBe("glimmer.language");
  });
});

describe("pageLanguage", () => {
  it("keeps a picked language, whatever the browser prefers", () => {
    expect(pageLanguage("fr", ["de-DE"])).toBe("fr");
  });

  it("follows the first language of the browser that the app has", () => {
    expect(pageLanguage("system", ["it-IT", "es-MX", "de"])).toBe("es");
  });

  it("falls back to English", () => {
    expect(pageLanguage("system", ["it-IT"])).toBe("en");
    expect(pageLanguage("system", [])).toBe("en");
  });
});
