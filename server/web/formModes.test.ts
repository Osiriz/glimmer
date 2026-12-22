import { expect, it } from "vitest";
import { isMessageKey } from "../../src/shared/i18n/messages";
import { SOURCES } from "../../src/sources/registry";
import { isWebChannel } from "../src/http/apiRegistrar";
import { availableModes } from "../src/sources/sourceTable";
import { SOURCE_GROUPS } from "./formModes";

const MODES = SOURCE_GROUPS.flatMap((group) => group.modes);

it("groups every source the server offers exactly once, and no other", () => {
  expect(MODES.toSorted()).toEqual(availableModes().toSorted());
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
