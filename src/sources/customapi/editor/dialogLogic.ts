/**
 * What the editor dialog remembers and decides, without its controls: the draft, the open card and the undo, the sample
 * and where it came from, what is unsaved and kept for the next time, and what may be sent.
 */

import { loginKind, readConnection } from "../connection";
import { CUSTOMAPI_MAX_PATTERNS } from "../constants";
import type { LoginKind } from "../connection";
import type { CustomapiSetup, Field } from "../model";
import { freeName, nameProblem } from "../ownCards";
import type { NameProblem } from "../ownCards";
import { valueAt } from "../paths";
import { expressionOf, plainMatch } from "../pattern";
import { wholeEntries } from "../sample";
import type { Sample } from "../sample";
import { firstProblem } from "./checks";
import type { PatternRunner, PatternState } from "./checks";
import type { ConnectionState, TypedConnection } from "./connectionForm";
import {
  addCard,
  draftPatterns,
  fieldKey,
  isFilled,
  moved,
  NEW_DRAFT,
  removeCard,
  setupOf,
  toggleField,
  usedRows,
} from "./draft";
import type { CardDraft, Draft, ToggleResult } from "./draft";
import type { CardPreview } from "./preview";
import { fieldOf } from "./listSetup";
import { rowKey } from "./sampleTree";
import type { TreeRow } from "./sampleTree";

/** The intervals of the dropdown, in seconds. */
const INTERVALS = [2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** The changes of a dialog that was closed without a decision (the browser can force that): they are not lost. */
let kept: { readonly key: string; readonly draft: Draft; readonly saved: string } | null = null;

/** A draft and its open card. */
export interface Snapshot {
  readonly draft: Draft;
  readonly active: number;
}

/** What a file filled in, to tell it from what the user typed. */
interface FilledIn {
  /** The name, null when the source had one. */
  readonly title: string | null;
  /** What was typed for the address and the login right after it. */
  readonly typed: string;
}

/** A state to go back to. */
export interface UndoState extends Snapshot {
  /** What else a file replaced. */
  readonly file?: {
    readonly sample: SampleState;
    /** The address and the login, null when the file left them alone. */
    readonly connection: ConnectionState | null;
    readonly filled: FilledIn | null;
  };
}

/** What {@link EditorSession.undo} went back to. */
export interface Undone {
  readonly draft: Draft;
  /** Whether a file was taken back. */
  readonly isFile: boolean;
  /** The address and the login to go back to, null when they stay as they are. */
  readonly connection: ConnectionState | null;
}

/** A sample, where it came from and which expressions were tried on it. */
interface SampleState {
  readonly sample: Sample | null;
  /** The connection the sample came from, null: the stored one. */
  readonly from: string | null;
  /** The expressions that may be run on it. */
  readonly tried: ReadonlySet<string>;
  /** The expressions that take too long on it. */
  readonly slow: ReadonlySet<string>;
}

const NO_SAMPLE: SampleState = { sample: null, from: null, tried: new Set(), slow: new Set() };

/**
 * The expressions as a runner sees them.
 * @param patterns the typed expressions
 * @returns their sources, without those that are not valid
 */
function sourcesOf(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => expressionOf(pattern)?.source ?? []);
}

/** What a click on a value of the sample did: it was put on the card or taken off, or why it cannot be on it. */
export type Toggled =
  /** `open`: the key of a list, whose options are the next thing to do. */
  | { readonly added: Draft; readonly open: string | null }
  | { readonly removed: Draft; readonly name: string }
  | Extract<ToggleResult, { readonly problem: string }>;

/** What came of saving: a card that is saved may still not start. */
export type SaveResult =
  | { readonly saved: false; readonly problem: string }
  | { readonly saved: true; readonly problem: string | null };

/** A sample that was asked for. */
export interface SampleRequest {
  /** The typed connection it is asked with, null for the stored one. */
  readonly from: string | null;
  /** The expressions that are tried on it. */
  readonly patterns: readonly string[];
}

/** Whether the setup of the draft may be sent, and why not. */
export type SaveCheck =
  | { readonly setup: CustomapiSetup }
  | { readonly contradiction: NonNullable<ReturnType<typeof firstProblem>> }
  | { readonly problem: "empty" | "tooLarge" | NameProblem };

/**
 * The intervals the dropdown offers; a saved one that is none of them is among them.
 * @param current the interval of the draft, in seconds
 * @returns the intervals, in order
 */
export function intervalChoices(current: number): readonly number[] {
  return INTERVALS.includes(current) ? INTERVALS : [...INTERVALS, current].toSorted((a, b) => a - b);
}

/**
 * Whether everything fits on the display.
 * @param previews what the cards would show
 * @returns how many values have no place, and whether there is any value at all
 */
export function fitOf(previews: readonly CardPreview[]): {
  readonly hidden: number;
  readonly filled: boolean;
} {
  return {
    hidden: previews.reduce((sum, each) => sum + each.hidden, 0),
    filled: previews.some(({ fields }) => fields.length > 0),
  };
}

/**
 * Whether a list without room for all its entries is longer than the sample: more is left out then than was counted.
 * @param previews what the cards would show
 * @param draft the draft they are made of
 * @param sample the sample, null without one
 * @returns true when there is such a list
 */
export function hidesInSample(
  previews: readonly CardPreview[],
  draft: Draft,
  sample: Sample | null,
): boolean {
  if (sample === null) return false;
  return previews.some(({ missing }, card) =>
    missing.some((each, at) => {
      const field = draft.cards[card]?.fields[at];
      if (!each?.entries || field?.display.kind !== "entries") return false;
      return wholeEntries(sample, valueAt(sample.data, field.path), field.display.form) !== null;
    }),
  );
}

/** The state of one opened dialog. */
export class EditorSession {
  private current: Draft;
  private open = 0;
  private savedText: string;
  private before: UndoState | null = null;
  private loadedSample = NO_SAMPLE;
  /** The expressions that were not typed in this dialog: a file can bring one that takes forever. */
  private readonly foreign = new Set<string>();
  /** The expressions of the saved setup and of the files: tried on every sample, because they can come back. */
  private readonly brought = new Set<string>();
  /** What the last file filled in. */
  private filled: FilledIn | null = null;
  private host: string | null = null;
  private login: LoginKind | null = null;
  /** The sample that is on its way. */
  private request: SampleRequest | null = null;
  /** The connection that was saved in this dialog. */
  private savedConnection: string | null = null;
  private discarded = false;

  private readonly key: string;

  /**
   * @param key what the dialog is about: changes that were kept for it are taken up again
   * @param stored the saved setup, null when there is none
   */
  constructor(key: string, stored: CustomapiSetup | null) {
    this.key = key;
    this.savedText = JSON.stringify(stored ?? NEW_DRAFT);
    this.current = kept?.key === key && kept.saved === this.savedText ? kept.draft : (stored ?? NEW_DRAFT);
    kept = null;
    this.bring(this.current);
  }

  /**
   * Remember the expressions that were not typed here.
   * @param draft the draft that has them
   */
  private bring(draft: Draft): void {
    const patterns = draftPatterns(draft);
    for (const pattern of patterns) this.brought.add(pattern);
    for (const source of sourcesOf(patterns)) this.foreign.add(source);
  }

  /** @returns what the user is setting up */
  get draft(): Draft {
    return this.current;
  }

  /** @returns the place of the open card */
  get active(): number {
    return this.open;
  }

  /** @returns the sample, null without one */
  get sample(): Sample | null {
    return this.loadedSample.sample;
  }

  /** @returns the kind of the stored login, null while it is not known */
  get storedLogin(): LoginKind | null {
    return this.login;
  }

  /** Runs the expressions on the sample, but none that was not typed here before the host has tried it. */
  readonly patterns: PatternRunner = {
    match: (expression, text) => (this.isBlocked(expression.source) ? null : plainMatch(expression, text)),
    stateOf: (pattern): PatternState => {
      const [source] = this.sample === null ? [] : sourcesOf([pattern ?? ""]);
      if (source === undefined || !this.isBlocked(source)) return "fine";
      return this.loadedSample.slow.has(source) ? "slow" : "untried";
    },
  };

  /**
   * Whether an expression may not be run: there is no time limit here.
   * @param source the expression
   * @returns true for one that takes too long, or could
   */
  private isBlocked(source: string): boolean {
    const { tried, slow } = this.loadedSample;
    return slow.has(source) || (this.foreign.has(source) && !tried.has(source));
  }

  /** @returns the host of the stored address, null while it is not known */
  get storedHost(): string | null {
    return this.host;
  }

  /**
   * Take a changed draft.
   * @param draft the draft
   * @param active the card to show
   */
  change(draft: Draft, active = this.open): void {
    // An expression that may not be run stays blocked while it is edited: the next version can take as long.
    const before = draftPatterns(this.current);
    const after = draftPatterns(draft);
    const gone = before.filter((pattern) => !after.includes(pattern));
    if (sourcesOf(gone).some((source) => this.isBlocked(source))) {
      const added = after.filter((pattern) => !before.includes(pattern));
      for (const source of sourcesOf(added)) this.foreign.add(source);
    }
    this.current = draft;
    this.open = active;
  }

  /**
   * Open another card.
   * @param index its place
   */
  openCard(index: number): void {
    this.open = index;
  }

  /** @returns the draft and the open card, to go back to */
  snapshot(): Snapshot {
    return { draft: this.current, active: this.open };
  }

  /**
   * Remember what was there before something was removed.
   * @param before the state to go back to
   */
  offerUndo(before: UndoState): void {
    this.before = before;
  }

  /** The offer to undo ends: something else was said or done since. */
  forgetUndo(): void {
    this.before = null;
  }

  /**
   * Go back to what was there before the last removal; its open card is open again.
   * @param typed what is typed for the address and the login now
   * @returns what to take, null when there is nothing to undo
   */
  undo(typed: TypedConnection): Undone | null {
    if (this.before === null) return null;
    const { active, draft, file } = this.before;
    this.current = draft;
    this.open = active;
    if (file === undefined) return { draft, isFile: false, connection: null };
    // What the user typed since stays.
    const connection = this.isFilledIn(typed) ? file.connection : null;
    this.loadedSample = file.sample;
    this.filled = file.filled;
    // Nobody waits for the sample of the file any more.
    this.request = null;
    return { draft, isFile: true, connection };
  }

  /**
   * Whether the address and the login are still as the last file left them.
   * @param typed what is typed now
   * @returns false when the user went on with them, or without a file
   */
  private isFilledIn(typed: TypedConnection): boolean {
    return this.filled?.typed === JSON.stringify(typed);
  }

  /**
   * Take what a file brings. The sample goes: the expressions of the file were not tried on it.
   * @param setup the setup of the file
   * @param otherNames the names of the other cards
   * @param connection what is typed for the address and the login
   * @param isStored whether an address is stored
   * @returns the draft, whether the address of the file is to be filled in, and the state to go back to. What the user
   *   typed or saved stays, but not what an earlier file filled in.
   */
  takeFile(
    setup: CustomapiSetup,
    otherNames: readonly string[],
    connection: ConnectionState,
    isStored: boolean,
  ): { readonly draft: Draft; readonly takesAddress: boolean; readonly before: UndoState } {
    const { typed } = connection;
    const takesAddress = !isStored && (typed.address.trim() === "" || this.isFilledIn(typed));
    const file = {
      sample: this.loadedSample,
      connection: takesAddress ? connection : null,
      filled: this.filled,
    };
    const before = { ...this.snapshot(), file };
    this.loadedSample = NO_SAMPLE;
    this.request = null;
    this.bring(setup);
    const { title } = this.current;
    const isNamed = title.trim() !== "" && title !== this.filled?.title;
    const name = isNamed ? title : freeName(setup.title, otherNames);
    this.filled = { title: isNamed ? null : name, typed: JSON.stringify(typed) };
    return { draft: { ...setup, title: name }, takesAddress, before };
  }

  /**
   * The address and the login of the file were filled in.
   * @param typed what the fields hold now
   */
  filledIn(typed: TypedConnection): void {
    this.filled = { title: this.filled?.title ?? null, typed: JSON.stringify(typed) };
  }

  /**
   * The draft with the open card moved.
   * @param step by how many places
   * @returns the draft and the new place, null when it cannot move there
   */
  movedCard(step: number): Snapshot | null {
    const cards = moved(this.current.cards, this.open, this.open + step);
    if (cards === this.current.cards) return null;
    return { draft: { ...this.current, cards }, active: this.open + step };
  }

  /** @returns the draft with an empty card at the end, and its place */
  addedCard(): Snapshot {
    return { draft: addCard(this.current), active: this.current.cards.length };
  }

  /** @returns the draft without the open card, and the card to show then */
  removedCard(): Snapshot {
    const draft = removeCard(this.current, this.open);
    return { draft, active: Math.min(this.open, draft.cards.length - 1) };
  }

  /**
   * Put a value of the sample on the open card, or take it off.
   * @param row the row of the value
   * @returns what it did, null for a row that has no value
   */
  toggled(row: TreeRow): Toggled | null {
    if (this.sample === null) return null;
    const { data, format } = this.sample;
    const field: Field | null = fieldOf(row, format);
    if (field === null) return null;
    const wasUsed = usedRows(this.current.cards[this.open], data).has(row.key);
    const result = toggleField(this.current, this.open, field, data);
    if ("problem" in result) return result;
    if (wasUsed) {
      // It is told by the name the user gave it.
      const now = this.current.cards[this.open]?.fields.find(({ path }) => rowKey(path, data) === row.key);
      return { removed: result.draft, name: now?.label || field.label };
    }
    const { fields } = result.draft.cards[this.open] as CardDraft;
    const open = field.display.kind === "entries" ? fieldKey(fields, fields.length - 1) : null;
    return { added: result.draft, open };
  }

  /** @returns the rows of the sample that are on the open card */
  usedRows(): ReadonlySet<string> {
    return usedRows(this.current.cards[this.open], this.sample?.data ?? null);
  }

  /** @returns what the list of values shows of the open card: the rows that are on it */
  marks(): string {
    return JSON.stringify([...this.usedRows()]);
  }

  /** @returns whether a sample is on its way */
  get isLoading(): boolean {
    return this.request !== null;
  }

  /**
   * A sample is asked for.
   * @param from the typed connection, null for the stored one
   * @returns the request, for {@link arrived}
   */
  ask(from: string | null): SampleRequest {
    // Those of the draft first: the host stops when all together take too long.
    const patterns = [...new Set([...draftPatterns(this.current), ...this.brought])];
    this.request = { from, patterns: patterns.slice(0, CUSTOMAPI_MAX_PATTERNS) };
    return this.request;
  }

  /**
   * The answer to a request is there.
   * @param request the request
   * @returns false when nobody waits for it any more: another connection was saved meanwhile
   */
  arrived(request: SampleRequest): boolean {
    if (this.request !== request) return false;
    this.request = null;
    return true;
  }

  /**
   * A sample was answered.
   * @param sample the sample
   * @param request the request
   */
  loaded(sample: Sample, request: SampleRequest): void {
    const { from, patterns } = request;
    const slow = new Set(sourcesOf(sample.slow));
    this.loadedSample = { sample, from, tried: new Set(sourcesOf(patterns)), slow };
    if (from === null || from === this.savedConnection) this.host = sample.host;
  }

  /**
   * The host said how the stored connection logs in.
   * @param login the kind of the login, undefined when it did not say
   */
  toldLogin(login: LoginKind | undefined): void {
    this.login = login ?? this.login;
  }

  /**
   * Whether something would be lost by closing.
   * @param address the typed address
   * @param hasWrongNumber whether a number of the open card cannot be used
   * @returns true when it would
   */
  isDirty(address: string, hasWrongNumber: boolean): boolean {
    return JSON.stringify(this.current) !== this.savedText || address.trim() !== "" || hasWrongNumber;
  }

  /**
   * Check the draft.
   * @param otherNames the names of the other cards
   * @returns the setup to send, or why the draft may not be sent
   */
  check(otherNames: readonly string[]): SaveCheck {
    const problem = nameProblem(this.current.title, otherNames);
    if (problem !== null) return { problem };
    const contradiction = firstProblem(this.current);
    return contradiction === null ? setupOf(this.current) : { contradiction };
  }

  /**
   * The setup was saved.
   * @param setup what was saved
   * @param sent the draft it was made of
   * @param connection the connection that was saved with it, null when the stored one stays
   * @returns true when the sample is that of another address and has to be asked for
   */
  saved(setup: CustomapiSetup, sent: Draft, connection: string | null): boolean {
    this.savedText = JSON.stringify(setup);
    this.filled = null;
    // What was changed while it was saved stays, as an unsaved change.
    if (this.current === sent) {
      this.current = setup;
      // The empty cards before the open one are gone.
      const place = sent.cards.slice(0, this.open).filter(isFilled).length;
      this.open = Math.min(place, setup.cards.length - 1);
    }
    // A sample on its way stays welcome when it comes from what is stored now.
    if (this.request?.from !== connection) this.request = null;
    if (connection === null) {
      // The sample of an address that was typed and not saved is not that of the stored one.
      const { sample, from } = this.loadedSample;
      if (sample === null || from === null || from === this.savedConnection) return false;
      this.loadedSample = NO_SAMPLE;
      return !this.isLoading;
    }
    this.savedConnection = connection;
    const saved = readConnection(connection, true);
    this.login = typeof saved === "string" ? null : loginKind(saved.login);
    const isNew = connection !== this.loadedSample.from;
    if (isNew) this.loadedSample = NO_SAMPLE;
    this.host = this.sample?.host ?? null;
    return isNew && !this.isLoading;
  }

  /** The user gave up the changes, or deleted the source. */
  discard(): void {
    this.discarded = true;
  }

  /**
   * The dialog is closed: unsaved changes that were not given up are kept for the next one.
   * @param key what the dialog is about now: a new one has its own once it is saved
   */
  close(key = this.key): void {
    if (!this.discarded && JSON.stringify(this.current) !== this.savedText) {
      kept = { key, draft: this.current, saved: this.savedText };
    }
  }

  /**
   * A save was answered after the dialog was closed: what it saved is not kept as unsaved.
   * @param sent the draft it was made of
   */
  savedClosed(sent: Draft): void {
    if (kept?.draft === sent) kept = null;
  }
}
