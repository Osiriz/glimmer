import { describe, expect, it } from "vitest";
import {
  DEFAULT_LANGUAGE_STATE,
  FALLBACK_LANGUAGE,
  LANGUAGE_NAMES,
  LANGUAGES,
  LOCALE_TAGS,
  matchLanguage,
  parseLanguageState,
  resolveLanguage,
  LanguageStateSchema,
} from "./languages";
import { buildLanguageChoices } from "./languageChoices";
import { setLanguage } from "./translate";

describe("matchLanguage", () => {
  it.each([
    ["de", "de"],
    ["de-DE", "de"],
    ["de_AT", "de"],
    ["DE-ch", "de"],
    ["fr", "fr"],
    ["fr-CA", "fr"],
    ["FR_be", "fr"],
    ["es", "es"],
    ["es-419", "es"],
    ["ES_mx", "es"],
    [" en-US ", "en"],
    ["en", "en"],
  ])("maps %s to %s", (tag, language) => {
    expect(matchLanguage(tag)).toBe(language);
  });

  it.each(["it-IT", "", "deu", "fra", "spa", "x-de", "zh-Hans-CN"])("has no language for %j", (tag) => {
    expect(matchLanguage(tag)).toBeNull();
  });
});

describe("resolveLanguage", () => {
  it("returns an explicit choice whatever the system says", () => {
    expect(resolveLanguage("en", ["de-DE"])).toBe("en");
    expect(resolveLanguage("de", ["en-US"])).toBe("de");
    expect(resolveLanguage("de", [])).toBe("de");
  });

  it("follows the system language", () => {
    expect(resolveLanguage("system", ["de-DE", "en-US"])).toBe("de");
    expect(resolveLanguage("system", ["en-GB"])).toBe("en");
  });

  it("takes the first preferred language the app has", () => {
    expect(resolveLanguage("system", ["it-IT", "de-DE", "en-US"])).toBe("de");
    expect(resolveLanguage("system", ["it-IT", "fr-CA", "en-US"])).toBe("fr");
    expect(resolveLanguage("system", ["pt-BR", "es-MX", "en-US"])).toBe("es");
  });

  it("falls back to English when the system has no language of ours", () => {
    expect(resolveLanguage("system", ["it-IT", "ja-JP"])).toBe(FALLBACK_LANGUAGE);
    expect(resolveLanguage("system", [])).toBe(FALLBACK_LANGUAGE);
  });
});

describe("languages", () => {
  it("has a name and a locale for every language, and English first as the fallback", () => {
    expect(LANGUAGES[0]).toBe(FALLBACK_LANGUAGE);
    for (const language of LANGUAGES) {
      expect(LANGUAGE_NAMES[language]).not.toBe("");
      expect(LOCALE_TAGS[language].startsWith(language)).toBe(true);
    }
  });
});

describe("parseLanguageState", () => {
  it("accepts a valid answer", () => {
    const state = { preference: "system", language: "de", systemLanguage: "de" };
    expect(parseLanguageState(state)).toEqual(state);
  });

  it.each([null, undefined, "de", {}, { preference: "it", language: "de", systemLanguage: "de" }])(
    "falls back to English for %j",
    (raw) => {
      expect(parseLanguageState(raw)).toEqual(DEFAULT_LANGUAGE_STATE);
    },
  );
});

describe("buildLanguageChoices", () => {
  it("offers the system language first, then every language under its own name", () => {
    setLanguage("en");
    const choices = buildLanguageChoices("de");
    expect(choices.map((choice) => choice.value)).toEqual(["system", ...LANGUAGES]);
    expect(choices[0]?.label).toContain(LANGUAGE_NAMES.de);
    expect(choices.slice(1).map((choice) => choice.label)).toEqual(LANGUAGES.map((l) => LANGUAGE_NAMES[l]));
  });
});

describe("DEFAULT_LANGUAGE_STATE", () => {
  it("is a valid state of the fallback language", () => {
    expect(LanguageStateSchema.parse(DEFAULT_LANGUAGE_STATE)).toEqual(DEFAULT_LANGUAGE_STATE);
  });
});
