/**
 * An own content source as a file, to pass it on: what it shows, how to set it up and, if wanted, its address with
 * placeholders. Never a user name, a password, a token, a value of the API or the colours.
 *
 * A file can come from anyone and from any version. It is checked in full; what this version does not know is left out in
 * the smallest piece that is still right without it, and everything left out is reported.
 */

import * as z from "zod";
import { CUSTOMAPI_ADDRESS_MAX_LENGTH, LoginKindSchema } from "./connection";
import type { LoginKind } from "./connection";
import {
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_COLUMNS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_NAME_MAX_LENGTH,
  CUSTOMAPI_NOTE_MAX_LENGTH,
} from "./constants";
import type { FileAddress } from "./fileAddress";
import { CustomapiSetupSchema, fitsSettings } from "./model";
import type { CustomapiSetup } from "./model";
import { strict } from "./strictSchema";

/** The largest file in bytes. */
export const SOURCE_FILE_MAX_BYTES = 1024 * 1024;

/** What every file says it is. */
const FORMAT = "glimmer-content-source";
/** Only rises when something that exists gets another meaning: this version cannot read such a file. */
const FORMAT_VERSION = 1;

/** The setup, with an issue for every name it does not know. */
const StrictSetupSchema = strict(CustomapiSetupSchema);

/** The kinds of login as a file names them. */
const FileLoginSchema = z
  .union([
    z.object({ type: z.enum(["none", "basic", "token"]) }),
    z.object({ type: z.literal("header"), name: z.string() }),
  ])
  .transform((login) => (login.type === "token" ? { type: "address" } : login))
  .pipe(LoginKindSchema);

/** What a file is made of. */
export interface SourceFileParts {
  readonly setup: CustomapiSetup;
  /** The version of Glimmer. */
  readonly version: string;
  readonly address: FileAddress | null;
  /** Null when it is not known. */
  readonly login: LoginKind | null;
}

/**
 * Write a file.
 * @param parts what goes into it
 * @returns its text
 */
export function sourceFileText(parts: SourceFileParts): string {
  const { setup, version, address, login } = parts;
  const { title, note, intervalS, columns, cards } = setup;
  const file = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    savedWith: version,
    ...address,
    ...(login === null ? {} : { login: login.type === "address" ? { type: "token" } : login }),
    setup: { title, note, intervalS, columns, cards },
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const UMLAUTS: Readonly<Record<string, string>> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  Ä: "Ae",
  Ö: "Oe",
  Ü: "Ue",
  ß: "ss",
};

/**
 * Write a text with plain letters, digits and hyphens.
 * @param text the text
 * @returns the text for the name of a file
 */
function plainText(text: string): string {
  return text
    .normalize("NFC")
    .replaceAll(/[äöüÄÖÜß]/g, (letter) => UMLAUTS[letter] as string)
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^a-z0-9]+/gi, "-")
    .replaceAll(/^-|-$/g, "");
}

/**
 * The name of a file.
 * @param title the name of the source
 * @param version the version of Glimmer
 * @returns the name, of plain letters, digits and hyphens
 */
export function sourceFileName(title: string, version: string): string {
  return `${plainText(title) || "content-source"}_Glimmer-${plainText(version)}.json`;
}

/** What was left out of a file. */
export interface LeftOut {
  /** `detail`: an option or another part of the file; `text`: the end of a text that is too long. */
  readonly what: "detail" | "text" | "value" | "list" | "column" | "section";
  /** What it is called, or its number. */
  readonly name: string;
  /** Where it was: the names or numbers of the section and the value, from the outside in. */
  readonly place: readonly string[];
}

/** What a file brings. */
export interface SourceFile {
  readonly setup: CustomapiSetup;
  /** The version that wrote it, null when it does not say. */
  readonly savedWith: string | null;
  readonly address: FileAddress | null;
  readonly login: LoginKind | null;
  readonly leftOut: readonly LeftOut[];
}

/** Why a file cannot be used: no JSON, no file of Glimmer, one of a newer format, too large, or nothing in it to show. */
export type SourceFileProblem = "noJson" | "other" | "newer" | "tooLarge" | "empty";

/**
 * Take out of a text what cannot be seen, or changes the order in which it is read.
 * @param text the text
 * @returns the text; its line breaks and tabs stay
 */
function visible(text: string): string {
  return text
    .replaceAll(/\r\n?/g, "\n")
    .replaceAll(/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, (sign) =>
      sign === "\n" || sign === "\t" ? sign : "",
    );
}

type Values = Record<string, unknown>;
const isObject = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const partOf = (value: unknown, name: string): unknown => (isObject(value) ? value[name] : undefined);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
type Issue = z.core.$ZodIssue;

/**
 * Close the gaps in a list.
 * @param owner what has the list
 * @param key where it is
 */
function closeGaps(owner: unknown, key: string): void {
  const list = partOf(owner, key);
  if (Array.isArray(list)) (owner as Values)[key] = list.filter(() => true);
}

/** Cuts what this version does not know out of the setup of a file, and remembers it. */
class Rescue {
  readonly leftOut: LeftOut[] = [];
  /** The names, or the numbers in the file, of the sections, the values and the columns. */
  private readonly names = new Map<unknown, string>();
  private readonly setup: Values;

  /**
   * @param setup the setup, which is changed
   */
  constructor(setup: Values) {
    this.setup = setup;
    const note = setup["note"];
    if (typeof note === "string") {
      const text = visible(note).trim();
      setup["note"] = text === "" ? undefined : text.slice(0, CUSTOMAPI_NOTE_MAX_LENGTH);
      if (text.length > CUSTOMAPI_NOTE_MAX_LENGTH)
        this.leftOut.push({ what: "text", name: "note", place: [] });
    }
    this.nameText(setup, "title");
    for (const [at, card] of listOf(setup["cards"]).entries()) {
      this.name(card, "title", at);
      for (const [index, field] of listOf(partOf(card, "fields")).entries()) {
        this.name(field, "label", index);
        const display = partOf(field, "display");
        const columns = listOf(partOf(display, "columns"));
        for (const [place, column] of columns.entries()) this.name(column, "label", place);
      }
    }
  }

  /**
   * Clean a name; one that is missing is empty.
   * @param owner what has the name
   * @param key where it is
   */
  private nameText(owner: Values, key: string): void {
    const text = owner[key] ?? "";
    if (typeof text === "string") owner[key] = visible(text).replaceAll(/\s/g, " ");
  }

  /**
   * Clean the name of a part and remember what to call it.
   * @param part the section, the value or the column
   * @param key where its name is
   * @param at its place
   */
  private name(part: unknown, key: string, at: number): void {
    if (!isObject(part)) return;
    this.nameText(part, key);
    const name = part[key];
    this.names.set(
      part,
      typeof name === "string" && name.trim() !== ""
        ? name.trim().slice(0, CUSTOMAPI_NAME_MAX_LENGTH)
        : String(at + 1),
    );
  }

  /**
   * Remember what is left out.
   * @param what what it is
   * @param name what it is called
   * @param place the parts it was in
   */
  private report(what: LeftOut["what"], name: string, place: readonly unknown[]): void {
    const names = place.map((part) => this.names.get(part)).filter((each) => each !== undefined);
    this.leftOut.push({ what, name: visible(name).slice(0, CUSTOMAPI_NAME_MAX_LENGTH), place: names });
  }

  /**
   * Leave out an entry of a list. The others keep their places until {@link round} is over.
   * @param what what it is
   * @param list the list
   * @param at the place of the entry
   * @param place the parts the list is in
   */
  private drop(what: LeftOut["what"], list: unknown[], at: number, place: readonly unknown[]): void {
    this.report(what, this.names.get(list[at]) ?? String(at + 1), place);
    delete list[at];
  }

  /**
   * Leave out the entries a list has no room for.
   * @param what what they are
   * @param list the list
   * @param max the most entries
   * @param place the parts the list is in
   */
  private dropRest(what: LeftOut["what"], list: unknown[], max: number, place: readonly unknown[]): void {
    for (let at = max; at < list.length; at += 1) this.drop(what, list, at, place);
  }

  /**
   * Leave out an option, or shorten a name.
   * @param owner what has it
   * @param key its name
   * @param place the parts it is in
   */
  private dropDetail(owner: Values, key: string, place: readonly unknown[]): void {
    const value = owner[key];
    if (key !== "title" && key !== "label") {
      this.report("detail", key, place);
      delete owner[key];
      return;
    }
    this.report("text", key, place);
    owner[key] = typeof value === "string" ? value.slice(0, CUSTOMAPI_NAME_MAX_LENGTH) : "";
  }

  /**
   * Leave out the names an object should not have.
   * @param issue the issue about them
   * @param place the parts the object is in
   * @returns false for another issue
   */
  private dropUnknown(issue: Issue, place: readonly unknown[]): boolean {
    if (issue.code !== "unrecognized_keys") return false;
    // It is still there: who calls this has looked for the part it belongs to.
    const owner = issue.path.reduce(
      (part: object, step) => (part as Values)[step as string] as object,
      this.setup,
    );
    for (const key of issue.keys) {
      this.report("detail", key, place);
      delete (owner as Values)[key];
    }
    return true;
  }

  /**
   * Leave out what an issue is about.
   * @param issue the issue
   */
  private cut(issue: Issue): void {
    const [top, at, part, index, ...rest] = issue.path as (string | number)[];
    const cards = listOf(this.setup["cards"]);
    if (top !== "cards") {
      if (!this.dropUnknown(issue, [])) this.dropDetail(this.setup, String(top), []);
      return;
    }
    if (at === undefined) {
      this.dropRest("section", cards, CUSTOMAPI_MAX_CARDS, []);
      return;
    }
    const card = cards[Number(at)];
    // Left out already, because of another issue.
    if (card === undefined) return;
    if (part === "title" || part === "wide") {
      this.dropDetail(card as Values, part, [card]);
      return;
    }
    const fields = listOf(partOf(card, "fields"));
    if (part === "fields" && index === undefined && fields.length > CUSTOMAPI_MAX_FIELDS) {
      this.dropRest("value", fields, CUSTOMAPI_MAX_FIELDS, [card]);
      return;
    }
    if (index === undefined) {
      if (!this.dropUnknown(issue, [card])) this.drop("section", cards, Number(at), []);
      return;
    }
    this.cutField(issue, card, fields, Number(index), rest);
  }

  /**
   * Leave out what an issue about a value is about.
   * @param issue the issue
   * @param card the section
   * @param fields its values
   * @param index the place of the value
   * @param path where the issue is in the value
   */
  private cutField(
    issue: Issue,
    card: unknown,
    fields: unknown[],
    index: number,
    path: readonly (string | number)[],
  ): void {
    const field = fields[index];
    const [option, part, at, key] = path;
    if (field === undefined) return;
    if (option === "label" || option === "size") {
      this.dropDetail(field as Values, option, [card, field]);
      return;
    }
    const display = partOf(field, "display");
    const isList = partOf(display, "kind") === "entries";
    if (isList && part === "columns") {
      const columns = listOf(partOf(display, "columns"));
      if (at === undefined && columns.length > CUSTOMAPI_MAX_COLUMNS) {
        this.dropRest("column", columns, CUSTOMAPI_MAX_COLUMNS, [card, field]);
        return;
      }
      if (at !== undefined) {
        const column = columns[Number(at)];
        const place = [card, field, column];
        if (column === undefined) return;
        if (key === "label") this.dropDetail(column as Values, key, place);
        else if (!this.dropUnknown(issue, place)) this.drop("column", columns, Number(at), [card, field]);
        return;
      }
    }
    // A condition that is not understood would let entries through that should not be there.
    if (!(isList && part === "filters") && this.dropUnknown(issue, [card, field])) return;
    this.drop(isList ? "list" : "value", fields, index, [card]);
  }

  /**
   * Leave out everything a check complained about.
   * @param issues the issues
   */
  round(issues: readonly Issue[]): void {
    for (const issue of issues) this.cut(issue);
    closeGaps(this.setup, "cards");
    for (const card of listOf(this.setup["cards"])) {
      closeGaps(card, "fields");
      for (const field of listOf(partOf(card, "fields"))) {
        closeGaps(partOf(field, "display"), "columns");
      }
    }
  }
}

/**
 * Read a file.
 * @param text its text
 * @returns what it brings, or why it cannot be used
 */
export function readSourceFile(text: string): SourceFile | SourceFileProblem {
  if (new TextEncoder().encode(text).length > SOURCE_FILE_MAX_BYTES) return "tooLarge";
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return "noJson";
  }
  if (!isObject(file) || file["format"] !== FORMAT) return "other";
  const { formatVersion, savedWith, address, placeholders, login, setup, ...others } = file;
  if (typeof formatVersion !== "number") return "other";
  if (formatVersion > FORMAT_VERSION) return "newer";
  if (!isObject(setup)) return "empty";

  const rescue = new Rescue(setup);
  const { leftOut } = rescue;
  let result = StrictSetupSchema.safeParse(setup);
  while (!result.success) {
    const before = leftOut.length;
    rescue.round(result.error.issues);
    // Also the end when no card is left: then nothing more can be cut.
    if (leftOut.length === before) return "empty";
    result = StrictSetupSchema.safeParse(setup);
  }
  if (!fitsSettings(result.data)) return "tooLarge";

  const lose = (name: string): void => {
    leftOut.push({ what: "detail", name: visible(name).slice(0, CUSTOMAPI_NAME_MAX_LENGTH), place: [] });
  };
  for (const name of Object.keys(others)) if (name !== "format") lose(name);
  const known = z.string().regex(/^\S+$/).max(CUSTOMAPI_ADDRESS_MAX_LENGTH).safeParse(address);
  if (!known.success && address !== undefined) lose("address");
  const names = z.array(z.string().min(1).max(100)).max(100).catch([]).parse(placeholders);
  const kind = FileLoginSchema.safeParse(login);
  if (!kind.success && login !== undefined) lose("login");
  const version = z
    .string()
    .regex(/^[\w.-]{1,30}$/)
    .safeParse(savedWith);
  return {
    setup: result.data,
    savedWith: version.data ?? null,
    // The place of the token is not one to be filled in by hand.
    address: known.success
      ? { address: visible(known.data), placeholders: names.filter((name) => name.toLowerCase() !== "token") }
      : null,
    login: kind.data ?? null,
    leftOut,
  };
}
