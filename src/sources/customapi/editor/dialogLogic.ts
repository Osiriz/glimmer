/**
 * What the editor dialog remembers and decides, without its controls: the draft, the open card and the undo, the sample
 * and where it came from, what is unsaved and kept for the next time, and what may be sent.
 */

import type { CustomapiSetup, Field } from "../model";
import { nameProblem } from "../ownCards";
import type { NameProblem } from "../ownCards";
import type { Sample } from "../sample";
import { firstProblem } from "./checks";
import { checkConnection, LOGIN_FIELDS } from "./connectionForm";
import type { ConnectionField, LoginType, TypedConnection } from "./connectionForm";
import { addCard, isFilled, moved, NEW_DRAFT, removeCard, setupOf, toggleField, usedRows } from "./draft";
import type { CardDraft, Draft, ToggleResult } from "./draft";
import type { CardPreview } from "./preview";
import { fieldKey, fieldOf } from "./listSetup";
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
 * An interval as the dropdown says it.
 * @param seconds the interval
 * @returns for example "30 s" or "5 min"
 */
export function intervalText(seconds: number): string {
  return seconds < 60 || seconds % 60 !== 0 ? `${seconds} s` : `${seconds / 60} min`;
}

/**
 * What the controls of the login show. A login belongs to an address, so it needs a typed one.
 * @param address the typed address
 * @param login the picked kind of login
 * @param isStored whether an address is stored
 * @returns whether the kind can be picked, what its first entry means and the fields that are shown
 */
export function loginView(
  address: string,
  login: LoginType,
  isStored: boolean,
): {
  readonly enabled: boolean;
  /** A stored login is not none. */
  readonly first: "none" | "unchanged";
  readonly fields: readonly ConnectionField[];
} {
  const enabled = address.trim() !== "";
  return {
    enabled,
    first: isStored && !enabled ? "unchanged" : "none",
    fields: enabled ? LOGIN_FIELDS[login] : [],
  };
}

/**
 * The address and the login to send.
 * @param typed the fields
 * @param isStored whether an address is stored
 * @param allowLoopback whether the machine Glimmer runs on may be asked
 * @returns the text to store (null: keep the stored one), or the text per wrong field
 */
export function connectionToSend(
  typed: TypedConnection,
  isStored: boolean,
  allowLoopback: boolean,
):
  | { readonly ok: true; readonly text: string | null }
  | Extract<ReturnType<typeof checkConnection>, { readonly ok: false }> {
  if (typed.address.trim() === "" && isStored) return { ok: true, text: null };
  return checkConnection(typed, allowLoopback);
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

/** The state of one opened dialog. */
export class EditorSession {
  private current: Draft;
  private open = 0;
  private savedText: string;
  private before: Snapshot | null = null;
  private loadedSample: Sample | null = null;
  /** The connection the sample came from, null: the stored one. */
  private sampleFrom: string | null = null;
  private host: string | null = null;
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
    return this.loadedSample;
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
  offerUndo(before: Snapshot): void {
    this.before = before;
  }

  /** The offer to undo ends: something else was said or done since. */
  forgetUndo(): void {
    this.before = null;
  }

  /**
   * Go back to what was there before the last removal; its open card is open again.
   * @returns the draft to take, null when there is nothing to undo
   */
  undo(): Draft | null {
    if (this.before === null) return null;
    this.open = this.before.active;
    return this.before.draft;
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
    if (this.loadedSample === null) return null;
    const { data, format } = this.loadedSample;
    const field: Field | null = fieldOf(row, format);
    if (field === null) return null;
    const wasUsed = usedRows(this.current.cards[this.open], data).has(row.key);
    const result = toggleField(this.current, this.open, field, data);
    if ("problem" in result) return result;
    if (wasUsed) return { removed: result.draft, name: field.label };
    const { fields } = result.draft.cards[this.open] as CardDraft;
    const open = field.display.kind === "entries" ? fieldKey(fields, fields.length - 1) : null;
    return { added: result.draft, open };
  }

  /** @returns the rows of the sample that are on the open card */
  usedRows(): ReadonlySet<string> {
    return usedRows(this.current.cards[this.open], this.loadedSample?.data ?? null);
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
    this.request = { from };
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
   * @param from the typed connection it came from, null for the stored one
   */
  loaded(sample: Sample, from: string | null): void {
    this.loadedSample = sample;
    this.sampleFrom = from;
    if (from === null || from === this.savedConnection) this.host = sample.host;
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
      const isStored = this.sampleFrom === null || this.sampleFrom === this.savedConnection;
      if (this.loadedSample === null || isStored) return false;
      this.loadedSample = null;
      this.sampleFrom = null;
      return !this.isLoading;
    }
    this.savedConnection = connection;
    const isNew = connection !== this.sampleFrom;
    if (isNew) this.loadedSample = null;
    this.host = this.loadedSample?.host ?? null;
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
