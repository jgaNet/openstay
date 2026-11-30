import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidNights } from './HotelsExceptions';

const DAY_MS = 86_400_000;

/** A day written YYYY-MM-DD, as a UTC midnight; anything else, or a day the calendar does not have, is null. */
function parseDay(raw: unknown): Date | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const day = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== raw ? null : day;
}

/** The day of an instant, YYYY-MM-DD, in UTC. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/**
 * The nights of a stay or of a block, in Hotels' words: from the night of `from` up to the night before `to`, as a calendar counts them.
 * Two valid days, the first before the second, 366 nights at most; anything else is refused by name.
 */
export class Nights extends ValueObject<{ from: string; to: string }> {
  static readonly MAX = 366;

  static create(raw: { from: unknown; to: unknown }): IResult<Nights> {
    const from = parseDay(raw.from);
    const to = parseDay(raw.to);
    if (!from || !to || to.getTime() <= from.getTime()) return Result.fail(new InvalidNights(raw.from, raw.to));
    if ((to.getTime() - from.getTime()) / DAY_MS > Nights.MAX) return Result.fail(new InvalidNights(raw.from, raw.to));
    return Result.ok(new Nights({ from: raw.from as string, to: raw.to as string }));
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  /** Each night, YYYY-MM-DD, in date order. */
  list(): string[] {
    const first = new Date(`${this.value.from}T00:00:00Z`).getTime();
    const last = new Date(`${this.value.to}T00:00:00Z`).getTime();
    const nights: string[] = [];
    for (let at = first; at < last; at += DAY_MS) nights.push(new Date(at).toISOString().slice(0, 10));
    return nights;
  }

  protected equalsValue(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
    return a.from === b.from && a.to === b.to;
  }
}

/**
 * A night of a unit as its calendar says it, in Hotels' words: `free` while a traveller may take it, `booked` while a booking or a
 * hold takes it, `blocked` while its host, or an outside calendar, keeps it (Booking's facts, read through UnitNights).
 */
export type NightState = 'free' | 'booked' | 'blocked';

/**
 * The units, in the type's order, free on every night: each one whose calendar says `free` for every night asked, and, when `bookable`
 * is given, that is in it (a unit whose listing is not published is never offered to a traveller). A unit the calendars do not name has
 * no night taken.
 */
export function freeUnits(
  unitIds: string[],
  states: Map<string, NightState[]>,
  bookable: Set<string> | null = null,
): string[] {
  return unitIds.filter(
    unitId =>
      (bookable === null || bookable.has(unitId)) && (states.get(unitId) ?? []).every(state => state === 'free'),
  );
}

/** One night of a room type as its host side reads it: how many units it has, and how many are free, booked or blocked. */
export interface NightOccupancy {
  date: string;
  units: number;
  free: number;
  booked: number;
  blocked: number;
}

/** Each night, in order, counted over the type's units from what their calendars say (`states`, by unit, in the order of `nights`). */
export function occupancyOf(unitIds: string[], nights: string[], states: Map<string, NightState[]>): NightOccupancy[] {
  return nights.map((date, index) => {
    const each = unitIds.map(unitId => states.get(unitId)?.[index] ?? 'free');
    return {
      date,
      units: unitIds.length,
      free: each.filter(state => state === 'free').length,
      booked: each.filter(state => state === 'booked').length,
      blocked: each.filter(state => state === 'blocked').length,
    };
  });
}
