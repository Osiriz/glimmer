/**
 * Time zones: wall time to an instant and back, with the rules of the runtime (`Intl`) or with those a calendar file
 * brings along (VTIMEZONE).
 */

import { DAY_MS, dayNumber } from "./days";
import { datesBetween } from "./recurrence";
import type { Budget, Recurrence } from "./recurrence";

/** The offsets of a place on earth. */
export interface Zone {
  /** How far the clocks are ahead of UTC at an instant, in milliseconds. */
  readonly offsetAt: (epoch: number) => number;
}

/** Coordinated Universal Time. */
export const UTC: Zone = { offsetAt: () => 0 };

/** One STANDARD or DAYLIGHT part of a VTIMEZONE. */
export interface Observance {
  /** The wall time it begins at for the first time, on the clock before the change. */
  readonly start: number;
  /** Further beginnings (RDATE). */
  readonly dates: readonly number[];
  readonly recurrence: Recurrence | null;
  /** The instant after which the recurrence has no more beginnings, Infinity without an UNTIL. */
  readonly until: number;
  readonly offsetFrom: number;
  readonly offsetTo: number;
}

/** A zone as a VTIMEZONE describes it. */
export interface ZoneDefinition {
  readonly id: string;
  readonly observances: readonly Observance[];
}

/** Offsets are looked up at the ends of blocks of this length; between equal ends nothing changes. */
const BLOCK_MS = 6 * DAY_MS;
/** Blocks remembered per zone (more than 250 years: a file with dates all over the time must not empty them). */
const MAX_BLOCKS = 16_384;
/** The span in which the changes of a VTIMEZONE are worked out. */
const CHANGES_FROM = dayNumber(1970, 1, 1) * DAY_MS;
const CHANGES_TO = dayNumber(2100, 1, 1) * DAY_MS;
/** Different zones one file may name; what goes beyond is read as local time. */
export const MAX_ZONES = 200;
/** Longest name of a zone that is looked at. */
const MAX_ID_LENGTH = 128;

/**
 * The instant of a wall time. As the standard says, a time that occurs twice means the first one, and a time that is
 * skipped is read with the offset before the change.
 * @param zone the time zone
 * @param wall the wall time, as if the clock ran on UTC
 * @returns milliseconds since the epoch
 */
export function toEpoch(zone: Zone, wall: number): number {
  const before = zone.offsetAt(wall - DAY_MS);
  const after = zone.offsetAt(wall + DAY_MS);
  if (before === after || zone.offsetAt(wall - before) === before) return wall - before;
  return zone.offsetAt(wall - after) === after ? wall - after : wall - before;
}

/**
 * The wall time of an instant.
 * @param zone the time zone
 * @param epoch milliseconds since the epoch
 * @returns the wall time, as if the clock ran on UTC
 */
export function toWall(zone: Zone, epoch: number): number {
  return epoch + zone.offsetAt(epoch);
}

/** A block of time with at most one change of the offset. */
interface Block {
  readonly before: number;
  readonly after: number;
  /** The instant of the change, Infinity without one. */
  readonly change: number;
}

/** A zone of the runtime. Asking `Intl` is slow, so its answers are kept block by block. */
class IntlZone implements Zone {
  private readonly blocks = new Map<number, Block>();
  private readonly format: Intl.DateTimeFormat;

  /** @param format prints an instant with the offset of the zone */
  constructor(format: Intl.DateTimeFormat) {
    this.format = format;
  }

  readonly offsetAt = (epoch: number): number => {
    const key = Math.floor(epoch / BLOCK_MS);
    let block = this.blocks.get(key);
    if (block === undefined) {
      if (this.blocks.size >= MAX_BLOCKS) this.blocks.clear();
      block = this.readBlock(key * BLOCK_MS);
      this.blocks.set(key, block);
    }
    return epoch < block.change ? block.before : block.after;
  };

  /**
   * @param start the beginning of the block
   * @returns its offsets, the change found to the second
   */
  private readBlock(start: number): Block {
    const before = this.readOffset(start);
    const after = this.readOffset(start + BLOCK_MS);
    if (before === after) return { before, after, change: Infinity };
    let low = start;
    let high = start + BLOCK_MS;
    while (high - low > 1000) {
      const middle = low + Math.floor((high - low) / 2000) * 1000;
      if (this.readOffset(middle) === before) low = middle;
      else high = middle;
    }
    return { before, after, change: high };
  }

  /**
   * @param epoch an instant
   * @returns the offset the runtime prints, "GMT+02:00" (only "GMT" for zero)
   */
  private readOffset(epoch: number): number {
    const text = this.format.format(epoch);
    const offset = text.slice(text.lastIndexOf("GMT") + 3);
    // Minutes and seconds may be missing: they are filled up with zeros.
    const parts = `${offset.slice(1)}:00:00`.split(":").slice(0, 3);
    const size = parts.reduce((total, part) => total * 60 + Number(part), 0);
    return (offset.startsWith("+") ? size : -size) * 1000 + 0;
  }
}

/** The zones of the runtime that were used, by their name in lower case. */
const intlZones = new Map<string, Zone>();

/**
 * A zone of the runtime.
 * @param name an IANA name, in any case
 * @returns the zone, or null when the runtime does not know it
 */
export function ianaZone(name: string): Zone | null {
  const key = name.toLowerCase();
  let zone = intlZones.get(key);
  if (zone === undefined) {
    try {
      zone = new IntlZone(new Intl.DateTimeFormat("en-US", { timeZone: name, timeZoneName: "longOffset" }));
    } catch {
      return null;
    }
    intlZones.set(key, zone);
  }
  return zone;
}

/**
 * The time zone of the host.
 * @param name its IANA name
 * @returns the zone, UTC when the runtime does not know the name
 */
export function hostZone(name: string): Zone {
  return ianaZone(name) ?? UTC;
}

/**
 * A zone from the description in a file.
 * @param definition the description
 * @param budget what working out its changes may cost
 * @returns the zone, or null when the description says nothing
 */
export function definedZone(definition: ZoneDefinition, budget: Budget): Zone | null {
  const changes = definition.observances
    .flatMap((observance) =>
      beginnings(observance, budget).map((wall) => ({
        at: wall - observance.offsetFrom,
        from: observance.offsetFrom,
        to: observance.offsetTo,
      })),
    )
    .toSorted((a, b) => a.at - b.at);
  const [first] = changes;
  if (first === undefined) return null;
  return {
    offsetAt: (epoch) => {
      let low = 0;
      let high = changes.length;
      let offset = first.from;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const change = changes[middle];
        if (change !== undefined && change.at <= epoch) {
          offset = change.to;
          low = middle + 1;
        } else {
          high = middle;
        }
      }
      return offset;
    },
  };
}

/**
 * The wall times an observance begins at.
 * @param observance the observance
 * @param budget what may be computed
 * @returns the times, not sorted
 */
function beginnings(observance: Observance, budget: Budget): number[] {
  const { start, dates, recurrence, until, offsetFrom } = observance;
  if (recurrence === null) return [start, ...dates];
  const repeated = datesBetween(recurrence, Math.max(start + 1, CHANGES_FROM), CHANGES_TO, budget);
  return [start, ...dates, ...repeated.filter((wall) => wall - offsetFrom <= until)];
}

/** Finds the zones a file names; every name is looked up once. */
export class ZoneBook {
  private readonly definitions = new Map<string, ZoneDefinition>();
  private readonly found = new Map<string, Zone | null>();
  private readonly budget: Budget;

  /**
   * @param definitions the zones the file describes
   * @param budget what working out their changes may cost
   */
  constructor(definitions: readonly ZoneDefinition[], budget: Budget) {
    for (const definition of definitions) this.definitions.set(definition.id.toLowerCase(), definition);
    this.budget = budget;
  }

  /**
   * @param id a TZID
   * @returns the zone, or null when nobody knows it (its times are read as local time)
   */
  zoneOf(id: string): Zone | null {
    const key = id.toLowerCase();
    let zone = this.found.get(key);
    if (zone === undefined) {
      if (this.found.size >= MAX_ZONES || id.length > MAX_ID_LENGTH) return null;
      zone = this.lookUp(id);
      this.found.set(key, zone);
    }
    return zone;
  }

  /**
   * A name with a region ("Europe/Berlin", also behind the prefix of the program that wrote it) means the zone of the
   * runtime. A short name ("EST", "W. Europe Standard Time") means what the file says, if it says anything.
   * @param id a TZID
   * @returns the zone, or null
   */
  private lookUp(id: string): Zone | null {
    const segments = id.split("/");
    if (segments.length > 1) {
      for (const name of [id, segments.slice(-3).join("/"), segments.slice(-2).join("/")]) {
        const zone = ianaZone(name);
        if (zone !== null) return zone;
      }
    }
    const definition = this.definitions.get(id.toLowerCase());
    return (definition && definedZone(definition, this.budget)) ?? ianaZone(id);
  }
}
