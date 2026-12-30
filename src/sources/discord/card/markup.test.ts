import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

// The inside of a <template> of the page.
function template(id: string): string {
  return new RegExp(`<template id="${id}">([\\s\\S]*?)</template>`).exec(markup)?.[1] ?? "";
}

describe("the Discord template page", () => {
  it("has every part of a row the page script fills in", () => {
    const parts = [...script.matchAll(/part(?:<[^>]*>)?\(row, "\.([\w-]+)"\)/g)].map(
      (match) => match[1] ?? "",
    );
    const person = parts.filter((name) => name.startsWith("person-"));
    const voice = parts.filter((name) => name.startsWith("vc-"));
    const roundPerson = parts.filter((name) => name.startsWith("round-person-"));
    expect(person.length).toBeGreaterThanOrEqual(4);
    expect(voice.length).toBeGreaterThanOrEqual(4);
    expect(roundPerson.length).toBeGreaterThanOrEqual(3);
    expect(person.length + voice.length + roundPerson.length).toBe(parts.length);
    for (const name of person)
      expect(template("person"), name).toMatch(new RegExp(`class="[^"]*\\b${name}\\b`));
    for (const name of voice)
      expect(template("voice-channel"), name).toMatch(new RegExp(`class="[^"]*\\b${name}\\b`));
    for (const name of roundPerson)
      expect(template("round-person"), name).toMatch(new RegExp(`class="[^"]*\\b${name}\\b`));
  });

  it("measures the online rows from their own list", () => {
    expect(styles).toMatch(/\.people \{[^}]*position: relative;/);
  });
});
