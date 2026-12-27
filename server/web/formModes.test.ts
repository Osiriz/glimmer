import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../src/shared/i18n/messages";
import { SOURCES } from "../../src/sources/registry";
import { isWebChannel } from "../src/http/apiRegistrar";
import { availableSources } from "../src/sources/sourceTable";
import { formOf, readPageMode, SOURCE_GROUPS } from "./formModes";

const MODES = SOURCE_GROUPS.flatMap((group) => group.modes);

it("groups every source the server offers exactly once, and no other; the own cards have a group of their own", () => {
  expect([...MODES, "customapi"].toSorted()).toEqual(availableSources().toSorted());
  for (const group of SOURCE_GROUPS) expect(isMessageKey(group.label), group.label).toBe(true);
});

it("may store and remove the secret of every source that has one", () => {
  const withSecret = Object.entries(SOURCES).filter(
    ([mode, source]) => source.secret !== null && MODES.some((name) => name === mode),
  );
  expect(withSecret.length).toBeGreaterThan(3);
  for (const [mode] of withSecret) {
    expect(isWebChannel(`${mode}:saveSecret`), mode).toBe(true);
    expect(isWebChannel(`${mode}:clearSecret`), mode).toBe(true);
  }
});

describe("an entry of the dropdown", () => {
  it("has the form of its source; all own cards share one", () => {
    expect(formOf("rss")).toBe("rss");
    expect(formOf("customapi:main")).toBe("customapi");
  });

  it("is read from a name of the server, unless the page has no form for it", () => {
    for (const mode of ["rss", "customapi:main"]) expect(readPageMode(mode)).toBe(mode);
    for (const mode of ["test", "mediaplayer", "customapi", "hologram"])
      expect(readPageMode(mode)).toBeNull();
  });
});
