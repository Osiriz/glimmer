import { beforeEach, describe, expect, it } from "vitest";
import type { DataValue } from "../answer";
import { connectionText } from "../connection";
import { CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_PATTERNS } from "../constants";
import type { CustomapiSetup } from "../model";
import type { Sample } from "../sample";
import { entriesDisplay, numberDisplay, pathOf, valuesSetup } from "../testData";
import { NO_CONNECTION } from "./connectionForm";
import type { ConnectionState } from "./connectionForm";
import { EditorSession, fitOf, hidesInSample, intervalChoices } from "./dialogLogic";
import { CUSTOMAPI_MIN_INTERVAL_S } from "../intervals";
import { NEW_DRAFT } from "./draft";
import type { Draft } from "./draft";
import { treeRows } from "./sampleTree";
import type { TreeRow } from "./sampleTree";

const NOTHING_TYPED = NO_CONNECTION.typed;
const GRANTED = { columns: false, wide: false, sizes: [] };

const FIELD = { label: "Power", path: pathOf("power"), display: numberDisplay("figure") };
const SETUP = valuesSetup([FIELD]);
const DATA: DataValue = { power: 5, rooms: [{ name: "Hall", temperature: 20 }], inverter: { volts: 230 } };
const sampleOf = (host: string, data: DataValue = DATA): Sample => ({
  ok: true,
  host,
  format: "json",
  data,
  cut: false,
  slow: [],
});
const rowOf = (name: string): TreeRow => {
  const row = treeRows(DATA, new Map(), "").find((each) => each.name === name);
  if (!row) throw new Error(`no row ${name}`);
  return row;
};
const renamed = (draft: Draft, title: string): Draft => ({ ...draft, title });

// What an earlier test kept is gone: a new session takes it, and closing it unchanged keeps nothing.
beforeEach(() => {
  new EditorSession("main", null).close();
  new EditorSession("main", SETUP).close();
});

/**
 * A session with a loaded sample.
 * @returns the session
 */
function loadedSession(): EditorSession {
  const session = new EditorSession("main", SETUP);
  session.loaded(sampleOf("api.example"), { from: null, patterns: [] });
  return session;
}

describe("a new session", () => {
  it("starts with the saved setup, or with a new draft", () => {
    expect(new EditorSession("main", SETUP).draft).toEqual(SETUP);
    const fresh = new EditorSession("main", null);
    expect(fresh.draft).toBe(NEW_DRAFT);
    expect([fresh.active, fresh.sample, fresh.storedHost]).toEqual([0, null, null]);
    expect(fresh.isDirty("", false)).toBe(false);
  });
});

describe("unsaved changes", () => {
  it("are a changed draft, a typed address or a number that cannot be used", () => {
    const session = new EditorSession("main", SETUP);
    expect(session.isDirty("  ", false)).toBe(false);
    expect(session.isDirty("x", false)).toBe(true);
    expect(session.isDirty("", true)).toBe(true);
    session.change(renamed(session.draft, "Other"));
    expect(session.isDirty("", false)).toBe(true);
  });

  it("are kept for the next session of the same setup, once", () => {
    const first = new EditorSession("main", SETUP);
    first.change(renamed(first.draft, "Other"));
    first.close();
    const second = new EditorSession("main", SETUP);
    expect(second.draft.title).toBe("Other");
    expect(second.isDirty("", false)).toBe(true);
    expect(new EditorSession("main", SETUP).draft).toEqual(SETUP);
  });

  it("are not kept for another card, also one with the same content", () => {
    const first = new EditorSession("new", null);
    first.change(renamed(first.draft, "Other"));
    first.close();
    expect(new EditorSession("00000001", null).draft).toBe(NEW_DRAFT);
  });

  it("are not kept for another setup, after giving them up or without any", () => {
    const first = new EditorSession("main", SETUP);
    first.change(renamed(first.draft, "Other"));
    first.close();
    expect(new EditorSession("main", null).draft).toBe(NEW_DRAFT);

    const second = new EditorSession("main", SETUP);
    second.change(renamed(second.draft, "Other"));
    second.discard();
    second.close();
    expect(new EditorSession("main", SETUP).draft).toEqual(SETUP);
  });
});

describe("cards", () => {
  it("adds, moves and removes them, and says which one is open then", () => {
    const session = new EditorSession("main", SETUP);
    const added = session.addedCard();
    expect([added.draft.cards.length, added.active]).toEqual([2, 1]);
    session.change(added.draft, added.active);
    expect(session.movedCard(1)).toBeNull();
    const left = session.movedCard(-1);
    expect(left?.active).toBe(0);
    expect(left?.draft.cards[0]).toEqual(added.draft.cards[1]);
    const removed = session.removedCard();
    expect([removed.draft.cards.length, removed.active]).toEqual([1, 0]);
    session.openCard(0);
    expect(session.active).toBe(0);
    expect(session.removedCard().active).toBe(0);
  });

  it("goes back to what was there before a removal, until something else happens", () => {
    const session = new EditorSession("main", SETUP);
    expect(session.undo(NOTHING_TYPED)).toBeNull();
    const before = session.snapshot();
    session.change(renamed(session.draft, "Less"), 0);
    session.offerUndo(before);
    session.openCard(3);
    expect(session.undo(NOTHING_TYPED)?.draft).toBe(before.draft);
    expect(session.active).toBe(0);
    session.forgetUndo();
    expect(session.undo(NOTHING_TYPED)).toBeNull();
  });
});

describe("values of the sample", () => {
  it("does nothing without a sample", () => {
    const session = new EditorSession("main", SETUP);
    expect(session.toggled(rowOf("power"))).toBeNull();
    expect(session.usedRows().size).toBe(1);
  });

  it("takes a value off the card and puts it on again", () => {
    const session = loadedSession();
    const row = rowOf("power");
    expect(session.usedRows().has(row.key)).toBe(true);
    const marks = session.marks();
    const off = session.toggled(row);
    if (off === null || !("removed" in off)) throw new Error("expected a removal");
    expect(off.name).toBe("Power");
    session.change(off.removed);
    expect(session.marks()).not.toBe(marks);
    const on = session.toggled(row);
    expect(on !== null && "added" in on).toBe(true);
  });

  it("tells what was taken off by the name the user gave it, if there is one", () => {
    const session = loadedSession();
    for (const [label, name] of [
      ["Solar", "Solar"],
      ["", "Power"],
    ] as const) {
      session.change(
        valuesSetup([
          { ...FIELD, path: pathOf("other") },
          { ...FIELD, label },
        ]),
      );
      expect(session.toggled(rowOf("power"))).toMatchObject({ name });
    }
  });

  it("says why a value cannot be on the card, and has nothing for an object", () => {
    const session = loadedSession();
    const fields = Array.from({ length: CUSTOMAPI_MAX_FIELDS }, (_value, index) => ({
      ...FIELD,
      path: pathOf(`v${index}`),
    }));
    session.change({ ...session.draft, cards: [{ type: "values", title: "", fields }] });
    expect(session.toggled(rowOf("power"))).toEqual({ problem: "full" });
    expect(session.toggled(rowOf("inverter"))).toBeNull();
  });

  it("tells which options to open after a list was added", () => {
    const session = loadedSession();
    const added = session.toggled(rowOf("rooms"));
    if (added === null || !("added" in added)) throw new Error("expected a list");
    expect(added.open).toBe(rowOf("rooms").key);
    expect(added.added.cards[0]?.fields.at(-1)?.display.kind).toBe("entries");
    session.change({ ...session.draft, cards: [{ type: "values", title: "", fields: [] }] });
    expect(session.toggled(rowOf("power"))).toMatchObject({ open: null });
  });
});

describe("what may be sent", () => {
  it("is the setup of the draft, else the problem or the contradiction", () => {
    expect(new EditorSession("main", SETUP).check([])).toEqual({ setup: SETUP });
    expect(new EditorSession("main", null).check([])).toEqual({ problem: "nameMissing" });
    expect(new EditorSession("main", SETUP).check([SETUP.title])).toEqual({ problem: "nameTaken" });
    const empty = new EditorSession("main", null);
    empty.change(renamed(empty.draft, "Solar"));
    expect(empty.check([])).toEqual({ problem: "empty" });
    const session = new EditorSession("main", SETUP);
    const fields = [{ ...FIELD, display: numberDisplay("bar", { min: 5, max: 1 }) }];
    session.change({ ...session.draft, cards: [{ type: "values", title: "", fields }] });
    expect(session.check([])).toMatchObject({
      contradiction: { card: 0, open: [JSON.stringify(FIELD.path)] },
    });
  });
});

/**
 * A card with a value, or an empty one.
 * @param title its name
 * @param isEmpty whether it has no value
 * @returns the card
 */
function card(title: string, isEmpty = false): Draft["cards"][number] {
  return { type: "values", title, fields: isEmpty ? [] : [FIELD] };
}

/**
 * Save cards.
 * @param cards the cards
 * @param active the open one
 * @returns the name of the card that is open afterwards
 */
function openAfter(cards: Draft["cards"], active: number): string | undefined {
  const session = new EditorSession("main", SETUP);
  session.change({ ...session.draft, cards }, active);
  const checked = session.check([]);
  if (!("setup" in checked)) throw new Error("expected a setup");
  session.saved(checked.setup, session.draft, null);
  return session.draft.cards[session.active]?.title;
}

describe("after saving", () => {
  it("takes the saved setup, and keeps what was changed while it was saved", () => {
    const session = new EditorSession("main", null);
    session.change(session.addedCard().draft, 1);
    const sent = session.draft;
    expect(session.saved(SETUP, sent, null)).toBe(false);
    expect([session.draft, session.active]).toEqual([SETUP, 0]);
    expect(session.isDirty("", false)).toBe(false);

    const changed = renamed(session.draft, "Later");
    session.change(changed);
    expect(session.saved(SETUP, sent, null)).toBe(false);
    expect(session.draft).toBe(changed);
    expect(session.isDirty("", false)).toBe(true);
  });

  it("keeps the sample of the connection that was saved, and its host", () => {
    const session = new EditorSession("main", SETUP);
    session.loaded(sampleOf("new.example"), { from: "typed", patterns: [] });
    expect(session.storedHost).toBeNull();
    expect(session.saved(SETUP, session.draft, "typed")).toBe(false);
    expect([session.storedHost, session.sample?.host]).toEqual(["new.example", "new.example"]);
  });

  it("keeps the sample of the stored connection when only the setup is saved later", () => {
    const session = new EditorSession("main", SETUP);
    session.loaded(sampleOf("new.example"), { from: "typed", patterns: [] });
    session.saved(SETUP, session.draft, "typed");
    expect(session.saved(SETUP, session.draft, null)).toBe(false);
    expect(session.sample?.host).toBe("new.example");
    // The same address again, asked for as the stored one.
    session.loaded(sampleOf("stored.example"), { from: null, patterns: [] });
    expect(session.storedHost).toBe("stored.example");
    expect(session.saved(SETUP, session.draft, null)).toBe(false);
    expect(session.sample?.host).toBe("stored.example");
  });

  it("does not ask again on its own when the sample of the saved address did not come", () => {
    const session = new EditorSession("main", SETUP);
    session.loaded(sampleOf("other.example"), { from: "typed", patterns: [] });
    expect(session.saved(SETUP, session.draft, "another")).toBe(true);
    expect(session.saved(SETUP, session.draft, null)).toBe(false);
  });

  it("drops the sample of another address", () => {
    const session = loadedSession();
    expect(session.storedHost).toBe("api.example");
    expect(session.saved(SETUP, session.draft, "another")).toBe(true);
    expect([session.sample, session.storedHost]).toEqual([null, null]);
  });

  it("keeps the open card open when empty ones before it are dropped", () => {
    const cards = [card("A", true), card("B"), card("C")];
    expect(openAfter(cards, 1)).toBe("B");
    expect(openAfter(cards, 2)).toBe("C");
    // The open one is dropped itself: the next one takes its place, or the last one.
    expect(openAfter(cards, 0)).toBe("B");
    expect(openAfter([card("A"), card("B", true)], 1)).toBe("A");
    expect(openAfter([card("A"), card("B")], 1)).toBe("B");
  });

  it("knows no host without a sample", () => {
    const session = new EditorSession("main", SETUP);
    expect(session.saved(SETUP, session.draft, "another")).toBe(true);
    expect(session.storedHost).toBeNull();
  });
});

describe("a sample on its way", () => {
  it("is waited for until it is there", () => {
    const session = new EditorSession("main", SETUP);
    expect(session.isLoading).toBe(false);
    const request = session.ask(null);
    expect(session.isLoading).toBe(true);
    expect(session.arrived(request)).toBe(true);
    expect(session.isLoading).toBe(false);
    expect(session.arrived(request)).toBe(false);
  });

  it("stays welcome when the address stays", () => {
    const session = new EditorSession("main", SETUP);
    const request = session.ask(null);
    expect(session.saved(SETUP, session.draft, null)).toBe(false);
    expect(session.arrived(request)).toBe(true);
  });

  it("is of no use when another address was saved meanwhile", () => {
    const session = new EditorSession("main", SETUP);
    const request = session.ask(null);
    expect(session.saved(SETUP, session.draft, "typed")).toBe(true);
    expect(session.isLoading).toBe(false);
    expect(session.arrived(request)).toBe(false);
  });

  it("is not asked for again when its address was saved meanwhile, and tells the stored host", () => {
    const session = loadedSession();
    const request = session.ask("typed");
    expect(session.saved(SETUP, session.draft, "typed")).toBe(false);
    expect([session.sample, session.storedHost]).toEqual([null, null]);
    expect(session.arrived(request)).toBe(true);
    session.loaded(sampleOf("new.example"), request);
    expect(session.storedHost).toBe("new.example");
  });
});

describe("the controls", () => {
  it("offers the intervals, also a saved one that is none of them", () => {
    expect(intervalChoices(30)).not.toContain(45);
    expect(intervalChoices(30)[0]).toBe(CUSTOMAPI_MIN_INTERVAL_S);
    expect(intervalChoices(45).slice(4, 7)).toEqual([30, 45, 60]);
  });

  it("counts what does not fit", () => {
    expect(fitOf([])).toEqual({ hidden: 0, filled: false });
    expect(fitOf([{ fields: [], missing: [], hidden: 0, refused: GRANTED }])).toEqual({
      hidden: 0,
      filled: false,
    });
    const view = {
      label: "",
      text: "",
      level: "normal",
      dot: null,
      visual: null,
      prose: false,
      entries: null,
    } as const;
    expect(
      fitOf([
        { fields: [], missing: [], hidden: 2, refused: GRANTED },
        { fields: [view], missing: [null], hidden: 1, refused: GRANTED },
      ]),
    ).toEqual({
      hidden: 3,
      filled: true,
    });
  });
});

describe("a save and what was typed meanwhile", () => {
  const changed: Draft = { ...SETUP, title: "Roof" };

  it("asks again for the sample when that of an unsaved address is listed and the stored one stays", () => {
    const session = new EditorSession("main", SETUP);
    session.loaded(sampleOf("other.example"), { from: "typed", patterns: [] });
    expect(session.saved(SETUP, session.draft, null)).toBe(true);
    expect(session.sample).toBeNull();
  });

  it("does not keep what a save answered after closing has saved", () => {
    const session = new EditorSession("answered", SETUP);
    session.change(changed);
    session.close();
    session.savedClosed(changed);
    expect(new EditorSession("answered", SETUP).draft).toEqual(SETUP);
  });

  it("keeps what was changed after the save was sent", () => {
    const session = new EditorSession("later", SETUP);
    session.change(changed);
    const later = renamed(changed, "Later");
    session.change(later);
    session.close();
    session.savedClosed(changed);
    expect(new EditorSession("later", SETUP).draft).toBe(later);
  });

  it("keeps it when the save failed", () => {
    const session = new EditorSession("failed", SETUP);
    session.change(changed);
    session.close();
    expect(new EditorSession("failed", SETUP).draft).toBe(changed);
  });

  it("keeps the changes of a new one under the key it has when it is closed", () => {
    const session = new EditorSession("new", null);
    session.change(changed);
    session.close("0000000a");
    expect(new EditorSession("0000000a", null).draft).toBe(changed);
  });
});

describe("a save answered after closing without anything kept", () => {
  it("has nothing to forget", () => {
    const session = new EditorSession("nothing", SETUP);
    session.close();
    session.savedClosed(SETUP);
    expect(new EditorSession("nothing", SETUP).draft).toEqual(SETUP);
  });
});

/**
 * A card with a list that has no room for everything.
 * @param entries how many entries have no room
 * @returns the preview
 */
const missing = (entries: number) => [
  { fields: [], missing: [null, { entries, columns: ["size"] }], hidden: 1, refused: GRANTED },
];

describe("hidesInSample", () => {
  const rooms: DataValue = [{ name: "Hall" }];
  const list = { label: "", path: pathOf("rooms"), display: entriesDisplay() };
  const draft: Draft = { ...NEW_DRAFT, cards: [{ type: "values", title: "", fields: [FIELD, list] }] };
  // The answer has 250 rooms, of which the sample holds one.
  const cut: Sample = {
    ...sampleOf("a.example", { rooms }),
    cut: true,
    partial: [{ at: ["rooms"], total: 250 }],
  };

  it("tells that a list with entries without room is longer than the sample", () => {
    expect(hidesInSample(missing(1), draft, cut)).toBe(true);
    // One card is enough.
    expect(hidesInSample([...missing(1), ...missing(0)], draft, cut)).toBe(true);
  });

  it("does not when the sample is whole, only attributes have no room, or there is no sample", () => {
    expect(hidesInSample(missing(1), draft, sampleOf("a.example", { rooms }))).toBe(false);
    expect(hidesInSample(missing(0), draft, cut)).toBe(false);
    expect(hidesInSample(missing(1), draft, null)).toBe(false);
    // What a preview says about a field that is no list, or is gone, does not count.
    const single = [{ fields: [], missing: [{ entries: 1, columns: [] }], hidden: 1, refused: GRANTED }];
    expect(hidesInSample(single, draft, cut)).toBe(false);
    expect(hidesInSample(missing(1), { ...draft, cards: [] }, cut)).toBe(false);
  });
});

const textField = (pattern: string) => ({
  label: "Text",
  path: pathOf("text"),
  display: { kind: "text" as const, pattern },
});
const runs = (session: EditorSession, pattern: string): boolean =>
  session.patterns.match(new RegExp(pattern, "u"), "a/a") !== null;

/**
 * As many texts as there can be expressions, each with its own.
 * @param start what the expressions start with
 * @returns the fields
 */
const manyTexts = (start: string) =>
  Array.from({ length: CUSTOMAPI_MAX_PATTERNS }, (_, index) => textField(`${start}${index}`));

describe("the expressions", () => {
  it("that were saved are run once the host has tried them on the sample", () => {
    const session = new EditorSession("main", valuesSetup([textField("a/a"), textField("(")]));
    expect(runs(session, "a/a")).toBe(false);
    // Without a sample there is nothing to say about it.
    expect(session.patterns.stateOf("a/a")).toBe("fine");
    const request = session.ask(null);
    expect(request.patterns).toEqual(["a/a", "("]);
    session.loaded(sampleOf("api.example"), request);
    expect([runs(session, "a/a"), session.patterns.stateOf("a/a")]).toEqual([true, "fine"]);
    expect([session.patterns.stateOf("("), session.patterns.stateOf(undefined)]).toEqual(["fine", "fine"]);
  });

  it("are sent up to the most the host takes, those of the draft first", () => {
    const session = new EditorSession("main", valuesSetup(manyTexts("old")));
    session.change(valuesSetup(manyTexts("new")));
    const { patterns } = session.ask(null);
    expect(patterns).toHaveLength(CUSTOMAPI_MAX_PATTERNS);
    expect(patterns.every((pattern) => pattern.startsWith("new"))).toBe(true);
  });

  it("that take too long are not run", () => {
    const session = new EditorSession("main", valuesSetup([textField("a+")]));
    session.loaded({ ...sampleOf("api.example"), slow: ["a+"] }, session.ask(null));
    expect([runs(session, "a+"), session.patterns.stateOf("a+")]).toEqual([false, "slow"]);
  });

  it("that replace several are tried first when only one of those took too long", () => {
    const session = new EditorSession("main", valuesSetup([textField("a+"), textField("b")]));
    session.loaded({ ...sampleOf("api.example"), slow: ["a+"] }, session.ask(null));
    session.change(valuesSetup([textField("a+c")]));
    expect([runs(session, "a+c"), session.patterns.stateOf("a+c")]).toEqual([false, "untried"]);
  });

  it("are not held up by another one that takes too long", () => {
    const session = new EditorSession("main", valuesSetup([textField("a+")]));
    session.loaded({ ...sampleOf("api.example"), slow: ["a+"] }, session.ask(null));
    session.change(valuesSetup([textField("a+"), textField("c")]));
    expect(session.patterns.stateOf("c")).toBe("fine");
    session.change(valuesSetup([textField("a+b"), textField("c")]));
    expect(["a+b", "c"].map((pattern) => session.patterns.stateOf(pattern))).toEqual(["untried", "fine"]);
  });

  it("that are typed are run at once", () => {
    expect(runs(loadedSession(), "a")).toBe(true);
  });
});

/**
 * What the fields hold after somebody typed an address and a login.
 * @param address the address
 * @returns the state of the fields
 */
const typedAt = (address: string): ConnectionState => ({
  ...NO_CONNECTION,
  typed: { ...NOTHING_TYPED, address, login: "basic", user: "me" },
});

/**
 * A source with one text.
 * @param pattern its expression
 * @returns the setup
 */
const withPattern = (pattern: string) =>
  valuesSetup([{ label: "", path: pathOf("power"), display: { kind: "text", pattern } }]);

/**
 * Take a file as the dialog does.
 * @param session the session
 * @param setup the setup of the file
 * @param now what the fields hold
 * @param filled what they hold after the file brought its address
 * @returns whether its address was taken
 */
function take(session: EditorSession, setup: Draft, now: ConnectionState, filled = now): boolean {
  const { draft, takesAddress, before } = session.takeFile(setup as CustomapiSetup, [], now, false);
  session.change(draft, 0);
  session.filledIn((takesAddress ? filled : now).typed);
  session.offerUndo(before);
  return takesAddress;
}

describe("a file", () => {
  const FILE = { ...SETUP, title: "File", cards: [...SETUP.cards, ...SETUP.cards] };

  it("takes the place of the sections but not of a typed name", () => {
    const session = loadedSession();
    session.ask(null);
    const { draft } = session.takeFile(FILE, [], NO_CONNECTION, false);
    expect(draft).toEqual({ ...FILE, title: SETUP.title });
    // Its expressions were not tried on the sample, and nobody waits for the one on its way.
    expect([session.sample, session.isLoading]).toEqual([null, false]);
  });

  it("brings a name, with a number when it is taken", () => {
    expect(new EditorSession("main", null).takeFile(FILE, ["file"], NO_CONNECTION, false).draft.title).toBe(
      "File (2)",
    );
  });

  it("takes spaces for an empty name and an empty address", () => {
    const session = new EditorSession("main", { ...SETUP, title: "  " });
    const { draft, takesAddress } = session.takeFile(FILE, [], typedAt("  "), false);
    expect([draft.title, takesAddress]).toEqual(["File", true]);
  });

  it("can be undone, also its sample", () => {
    const session = loadedSession();
    const { draft, before } = session.takeFile(FILE, [], NO_CONNECTION, false);
    session.change(draft, 1);
    session.offerUndo(before);
    expect(session.undo(NOTHING_TYPED)?.draft).toEqual(SETUP);
    expect([session.active, session.sample?.host]).toEqual([0, "api.example"]);
  });

  it("leaves a typed or a stored address alone, also when it is undone", () => {
    const session = new EditorSession("main", null);
    const mine = typedAt("https://mine.example/");
    expect(take(session, FILE, mine)).toBe(false);
    expect(session.undo(mine.typed)).toMatchObject({ isFile: true, connection: null });
    const stored = new EditorSession("main", SETUP).takeFile(FILE, [], NO_CONNECTION, true);
    expect(stored.takesAddress).toBe(false);
  });

  it("brings an address that goes again with it, but not after the user went on with it", () => {
    const session = new EditorSession("main", null);
    const first = typedAt("https://one.example/");
    expect(take(session, FILE, NO_CONNECTION, first)).toBe(true);
    const { before } = session.takeFile(FILE, [], first, false);
    session.offerUndo(before);
    expect(session.undo(typedAt("https://other.example/").typed)?.connection).toBeNull();

    const other = new EditorSession("main", null);
    take(other, FILE, NO_CONNECTION, first);
    expect(other.undo(first.typed)?.connection).toEqual(NO_CONNECTION);
  });

  it("takes the place of what an earlier file filled in, and gives it back", () => {
    const session = new EditorSession("main", null);
    const [first, second] = [typedAt("https://one.example/"), typedAt("https://two.example/")];
    take(session, FILE, NO_CONNECTION, first);
    expect(take(session, renamed(FILE, "Two"), first, second)).toBe(true);
    expect(session.draft.title).toBe("Two");
    expect(session.undo(second.typed)).toMatchObject({ draft: { title: "File" }, connection: first });
    // A name the user typed stays, and so does that of a source that was saved meanwhile.
    session.change(renamed(session.draft, "Mine"));
    take(session, FILE, first, second);
    expect(session.draft.title).toBe("Mine");
    const saved = new EditorSession("main", null);
    take(saved, FILE, NO_CONNECTION);
    saved.saved(FILE, saved.draft, null);
    take(saved, renamed(FILE, "Two"), NO_CONNECTION);
    expect(saved.draft.title).toBe("File");
  });

  it("still tells what the first file filled in from what was typed, after the second one was undone", () => {
    const session = new EditorSession("main", null);
    const [first, second] = [typedAt("https://one.example/"), typedAt("https://two.example/")];
    take(session, FILE, NO_CONNECTION, first);
    take(session, renamed(FILE, "Two"), first, second);
    session.undo(second.typed);
    expect(take(session, renamed(FILE, "Three"), first, second)).toBe(true);
    expect(session.draft.title).toBe("Three");
  });

  it("leaves the address alone when something else is undone, and nobody waits for its sample then", () => {
    const session = new EditorSession("main", null);
    const first = typedAt("https://one.example/");
    take(session, FILE, NO_CONNECTION, first);
    const request = session.ask(null);
    const less = session.snapshot();
    session.change(NEW_DRAFT);
    session.offerUndo(less);
    expect(session.undo(first.typed)).toEqual({ draft: less.draft, isFile: false, connection: null });
    expect(session.isLoading).toBe(true);
    const { before } = session.takeFile(FILE, [], first, false);
    session.offerUndo(before);
    const late = session.ask(null);
    session.undo(first.typed);
    expect([session.arrived(request), session.arrived(late)]).toEqual([false, false]);
  });

  it("does not run its expressions before they were tried", () => {
    const session = loadedSession();
    const field = { label: "", path: pathOf("power"), display: { kind: "text" as const, pattern: "a" } };
    session.change(session.takeFile(valuesSetup([field]), [], NO_CONNECTION, false).draft);
    session.loaded(sampleOf("api.example"), { from: null, patterns: [] });
    expect(session.patterns.stateOf("a")).toBe("untried");
    session.loaded(sampleOf("api.example"), session.ask(null));
    expect(session.patterns.stateOf("a")).toBe("fine");
  });

  it("tries an expression that is not in the draft at the moment as well: undoing brings it back", () => {
    const field = { label: "", path: pathOf("power"), display: { kind: "text" as const, pattern: "a" } };
    const session = new EditorSession("main", valuesSetup([field]));
    const before = session.snapshot();
    session.change(NEW_DRAFT);
    session.offerUndo(before);
    session.loaded(sampleOf("api.example"), session.ask(null));
    session.undo(NOTHING_TYPED);
    expect(session.patterns.stateOf("a")).toBe("fine");
  });

  it("does not run an edited version of an expression that takes too long before it was tried", () => {
    const session = new EditorSession("main", withPattern("a+$"));
    const request = session.ask(null);
    session.loaded({ ...sampleOf("api.example"), slow: ["a+$"] }, request);
    expect(session.patterns.stateOf("a+$")).toBe("slow");
    for (const typed of ["a+", "a+:"]) {
      session.change(withPattern(typed));
      expect(session.patterns.stateOf(typed)).toBe("untried");
      expect(session.patterns.match(new RegExp(typed), "aaa:")).toBeNull();
    }
    session.loaded(sampleOf("api.example"), session.ask(null));
    expect(session.patterns.stateOf("a+:")).toBe("fine");
    // One that is typed from the start, or in place of a good one, is run at once.
    session.change(withPattern("a:"));
    expect(session.patterns.stateOf("a:")).toBe("fine");
  });
});

it("knows the kind of the stored login once the host said it or it was saved", () => {
  const session = new EditorSession("main", SETUP);
  expect(session.storedLogin).toBeNull();
  session.toldLogin({ type: "basic" });
  session.toldLogin(undefined);
  expect(session.storedLogin).toEqual({ type: "basic" });
  const login = { type: "header", name: "X-API-Key", value: "secret" } as const;
  session.saved(SETUP, session.draft, connectionText({ address: "http://192.0.2.1/", login }));
  expect(session.storedLogin).toEqual({ type: "header", name: "X-API-Key" });
  session.saved(SETUP, session.draft, "damaged");
  expect(session.storedLogin).toBeNull();
});

describe("what the session knows without being told twice", () => {
  it("marks the row of an entry that is chosen by its place", () => {
    const path = [...pathOf("rooms"), { step: "index" as const, index: 0 }, ...pathOf("temperature")];
    const session = new EditorSession("main", valuesSetup([{ ...FIELD, path }]));
    session.loaded(sampleOf("api.example"), { from: null, patterns: [] });
    const row = treeRows(DATA, new Map(), "temperature").find(({ name }) => name === "temperature")!;
    expect([...session.usedRows()]).toContain(row.key);
  });

  it("knows the login of a saved address on the same machine", () => {
    const session = new EditorSession("main", SETUP);
    const login = { type: "basic" as const, user: "me", password: "p" };
    session.saved(SETUP, session.draft, connectionText({ address: "http://localhost/x", login }));
    expect(session.storedLogin).toEqual({ type: "basic" });
  });
});
