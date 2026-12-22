import { afterEach, describe, expect, it, vi } from "vitest";
import { MESSAGES } from "./messages";
import { formatMessage, formatNumber, getLanguage, setLanguage, t, tn, translateIn } from "./translate";

afterEach(() => setLanguage("en"));

describe("formatMessage", () => {
  it("fills the places by name, also several times", () => {
    expect(formatMessage("{a} and {b} and {a}", { a: 1, b: "x" })).toBe("1 and x and 1");
  });

  it("leaves a place without a value as it is", () => {
    expect(formatMessage("hello {name}", {})).toBe("hello {name}");
  });

  it("returns a text without values untouched", () => {
    expect(formatMessage("a {b}")).toBe("a {b}");
  });
});

describe("t and the language of the process", () => {
  it("starts in English and follows setLanguage", () => {
    expect(getLanguage()).toBe("en");
    const english = t("connection.off");
    setLanguage("de");
    expect(getLanguage()).toBe("de");
    expect(t("connection.off")).toBe(MESSAGES.de["connection.off"]);
    expect(t("connection.off")).not.toBe(english);
  });

  it("fills the values", () => {
    expect(t("connection.connected", { port: "COM3" })).toContain("COM3");
  });
});

describe("translateIn", () => {
  it("uses the English text for a text the language lacks", () => {
    const original = MESSAGES.de["connection.off"];
    try {
      (MESSAGES.de as Record<string, string | undefined>)["connection.off"] = undefined;
      expect(translateIn("de", "connection.off")).toBe(MESSAGES.en["connection.off"]);
    } finally {
      (MESSAGES.de as Record<string, string | undefined>)["connection.off"] = original;
    }
  });

  it("shows the key when no language has the text", () => {
    expect(translateIn("de", "no.such.key" as never)).toBe("no.such.key");
  });
});

describe("tn", () => {
  it("picks the form of the count, in English and in German", () => {
    for (const language of ["en", "de"] as const) {
      setLanguage(language);
      expect(tn("rss.added", 1)).toBe(translateIn(language, "rss.added.one", { count: "1" }));
      expect(tn("rss.added", 5)).toBe(translateIn(language, "rss.added.other", { count: "5" }));
      expect(tn("rss.added", 0)).toBe(translateIn(language, "rss.added.other", { count: "0" }));
    }
  });

  it("uses the singular for 0 and 1 in French, and the general form for large round numbers", () => {
    setLanguage("fr");
    expect(tn("rss.added", 0)).toBe(translateIn("fr", "rss.added.one", { count: "0" }));
    expect(tn("rss.added", 1)).toBe(translateIn("fr", "rss.added.one", { count: "1" }));
    expect(tn("rss.added", 2)).toBe(translateIn("fr", "rss.added.other", { count: "2" }));
    // French has a "many" form (1 000 000); the catalogue has none, so the general form is used.
    expect(tn("rss.added", 1_000_000)).toBe(
      translateIn("fr", "rss.added.other", { count: "1\u202F000\u202F000" }),
    );
  });

  it("uses the plural for 0 in Spanish", () => {
    setLanguage("es");
    expect(tn("rss.added", 0)).toBe(translateIn("es", "rss.added.other", { count: "0" }));
    expect(tn("rss.added", 1)).toBe(translateIn("es", "rss.added.one", { count: "1" }));
    expect(tn("rss.added", 1_000_000)).toBe(translateIn("es", "rss.added.other", { count: "1.000.000" }));
  });
});

describe("formatNumber", () => {
  it("writes numbers the way the language does", () => {
    expect(formatNumber(1234.5, 1)).toBe("1,234.5");
    setLanguage("de");
    expect(formatNumber(1234.5, 1)).toBe("1.234,5");
    expect(formatNumber(5126)).toBe("5.126");
    setLanguage("fr");
    // French groups thousands with a narrow no-break space (U+202F).
    expect(formatNumber(1234.5, 1)).toBe("1\u202F234,5");
    setLanguage("es");
    // Spanish groups thousands only from five digits on (RAE).
    expect(formatNumber(1234.5, 1)).toBe("1234,5");
    expect(formatNumber(12_345)).toBe("12.345");
  });

  it("shows exactly the requested decimals", () => {
    expect(formatNumber(2, 1)).toBe("2.0");
  });

  it("uses the general form when a language has no text for the form of the count", () => {
    const select = vi.spyOn(Intl.PluralRules.prototype, "select").mockReturnValue("few");
    try {
      expect(tn("rss.added", 3)).toBe(translateIn("en", "rss.added.other", { count: "3" }));
    } finally {
      select.mockRestore();
    }
  });
});
