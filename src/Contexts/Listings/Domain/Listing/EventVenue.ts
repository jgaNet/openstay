import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidAttendees,
  InvalidDeposit,
  InvalidSleepers,
  NoEventTypeTaken,
  UnknownEventType,
} from './ListingExceptions';

/** The events a venue may take, in the order a host reads them (the event-venues storm): a closed list. */
export const EVENT_TYPES = [
  'wedding',
  'birthday',
  'family-party',
  'seminar',
  'association-party',
  'concert',
  'other',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/** Whether a word is one of the events a venue may take. */
export function isEventType(raw: unknown): raw is EventType {
  return EVENT_TYPES.some(each => each === raw);
}

/** The largest deposit a host asks, in the listing's currency's major unit: 3,000 (the event-venues storm). */
export const DEPOSIT_MAX_MAJOR = 3000;

/** The largest deposit in the minor unit of `currency`: the yen has none smaller, every other currency Port Ouvert prices in has cents. */
export function depositMaxOf(currency: string): number {
  return currency === 'JPY' ? DEPOSIT_MAX_MAJOR : DEPOSIT_MAX_MAJOR * 100;
}

interface EventVenueValue {
  attendees: number;
  sleeps: number;
  eventTypes: EventType[];
  deposit: number;
}

/**
 * A listing its host lets as a place for gatherings (the event-venues storm): the people it receives (1 to 10,000), those it sleeps
 * (0 to 16, 0 for a venue that sleeps nobody), the events it takes from a closed list (one at least, each once, in the list's order),
 * and the deposit its host asks, in the minor unit of the listing's currency (0 to 3,000 of its major unit, 0 for none). A venue is let
 * by the day, 1 to 3 days, always on request, and never for free.
 */
export class EventVenue extends ValueObject<EventVenueValue> {
  static readonly ATTENDEES_MIN = 1;
  static readonly ATTENDEES_MAX = 10_000;
  static readonly SLEEPS_MAX = 16;
  /** The longest event a venue is let for, in days: a deposit held the day before and released three days after fits a provider's hold. */
  static readonly MAX_DAYS = 3;

  static declare(
    raw: { attendees: unknown; sleeps?: unknown; eventTypes: unknown; deposit?: unknown },
    currency: string,
  ): IResult<EventVenue> {
    const { attendees, eventTypes } = raw;
    if (
      !Number.isInteger(attendees) ||
      (attendees as number) < EventVenue.ATTENDEES_MIN ||
      (attendees as number) > EventVenue.ATTENDEES_MAX
    ) {
      return Result.fail(new InvalidAttendees(attendees));
    }
    const sleeps = raw.sleeps === undefined || raw.sleeps === null ? 0 : raw.sleeps;
    if (!Number.isInteger(sleeps) || (sleeps as number) < 0 || (sleeps as number) > EventVenue.SLEEPS_MAX) {
      return Result.fail(new InvalidSleepers(sleeps));
    }
    if (!Array.isArray(eventTypes)) return Result.fail(new UnknownEventType(eventTypes));
    const unknown = eventTypes.find(each => !isEventType(each));
    if (unknown !== undefined) return Result.fail(new UnknownEventType(unknown));
    if (eventTypes.length === 0) return Result.fail(new NoEventTypeTaken());
    const deposit = raw.deposit === undefined || raw.deposit === null ? 0 : raw.deposit;
    if (!Number.isInteger(deposit) || (deposit as number) < 0 || (deposit as number) > depositMaxOf(currency)) {
      return Result.fail(new InvalidDeposit(deposit, depositMaxOf(currency)));
    }
    return Result.ok(
      new EventVenue({
        attendees: attendees as number,
        sleeps: sleeps as number,
        eventTypes: EVENT_TYPES.filter(each => eventTypes.includes(each)),
        deposit: deposit as number,
      }),
    );
  }

  get attendees(): number {
    return this.value.attendees;
  }

  get sleeps(): number {
    return this.value.sleeps;
  }

  get eventTypes(): EventType[] {
    return [...this.value.eventTypes];
  }

  get deposit(): number {
    return this.value.deposit;
  }

  protected equalsValue(a: EventVenueValue, b: EventVenueValue): boolean {
    return (
      a.attendees === b.attendees &&
      a.sleeps === b.sleeps &&
      a.deposit === b.deposit &&
      a.eventTypes.join() === b.eventTypes.join()
    );
  }

  private constructor(value: EventVenueValue) {
    super(value);
  }
}
