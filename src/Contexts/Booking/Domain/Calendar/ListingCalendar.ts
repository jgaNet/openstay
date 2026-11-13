import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { NightAvailability } from './CalendarReadModels';
import {
  InvalidCalendarLink,
  NightCapReached,
  NightsAlreadyBooked,
  NightsNotAvailable,
  NightsNotHeld,
  NotTheListingHost,
} from './CalendarExceptions';
import {
  CalendarLinkRotatedEvent,
  NightsBlockedEvent,
  NightsReleasedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from './CalendarEvents';
import { NightRange } from './NightRange';

/** A night a booking took: the booking, and when its hold ends (null once it is confirmed, so it is kept for good). */
export interface BookedNightSnapshot {
  night: string;
  bookingId: string;
  /** An ISO instant while the booking is a request waiting for its host; null for a confirmed booking. */
  heldUntil: string | null;
  /** The traveller a traveller's hold keeps the night for, who may quote and book it; null for any booking. */
  heldFor?: string | null;
}

export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  hostId: string;
  /** The blocked nights, each YYYY-MM-DD. */
  blockedNights: string[];
  /** The nights taken by a booking, each with the booking that took it. */
  bookedNights: BookedNightSnapshot[];
  /** The secret address the calendar is read at (feature 95); null until one is made. */
  calendarLink?: string | null;
  /** As stored: a version is never trusted to be the next one. */
  version: number;
}

/**
 * A calendar's secret address is a run of at least 32 letters and digits that does not contain the listing's id, so that
 * it tells nobody which listing it is (feature 95).
 */
export function isValidCalendarLink(secret: string, listingId: string): boolean {
  return /^[A-Za-z0-9]{32,}$/.test(secret) && !secret.includes(listingId);
}

/** The calendar year a night falls in: a night is YYYY-MM-DD. */
function yearOf(night: string): string {
  return night.slice(0, 4);
}

interface Taken {
  bookingId: string;
  heldUntil: Date | null;
  heldFor: string | null;
}

/** Who asks for the nights: the traveller a hold keeps them for finds them free. Nobody named is anybody else. */
export interface Asker {
  for?: Id | null;
}

/**
 * The nights of one listing that its host has blocked: a night blocked is one no traveller may book. The host of
 * the listing is the only one who blocks or frees a night; it is the host the listing had when the calendar was
 * made, which a listing keeps for good. Blocking a blocked night, or freeing a free one, changes nothing.
 *
 * A booking takes the nights of its stay. A confirmed booking's nights are taken for good. A request holds its nights
 * until its hold ends: while it is live no one else may book, quote, search or block them; once it has run out the
 * nights are free again, at that moment, and a request declined or expired releases them. Time is a parameter.
 * A traveller's hold takes nights the same way, with its expiry, except that they stay free for its own traveller.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #hostId: Id;
  readonly #blocked: Set<string>;
  readonly #booked: Map<string, Taken>;
  #calendarLink: string | null;

  private constructor(
    id: Id,
    listingId: string,
    hostId: Id,
    blocked: Set<string>,
    booked: Map<string, Taken>,
    calendarLink: string | null,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#hostId = hostId;
    this.#blocked = blocked;
    this.#booked = booked;
    this.#calendarLink = calendarLink;
  }

  /** A calendar of a listing with no night blocked yet. It records nothing: no night has changed. */
  static create({ listingId, hostId }: { listingId: string; hostId: Id }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, hostId, new Set(), new Map(), null, 0);
  }

  /** Rebuilds a calendar from storage. It records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.hostId),
      new Set(snapshot.blockedNights),
      new Map(
        snapshot.bookedNights.map(each => [
          each.night,
          {
            bookingId: each.bookingId,
            heldUntil: each.heldUntil ? new Date(each.heldUntil) : null,
            heldFor: each.heldFor ?? null,
          },
        ]),
      ),
      snapshot.calendarLink ?? null,
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  /** The secret address the calendar is read at, or null while none was made. */
  get calendarLink(): string | null {
    return this.#calendarLink;
  }

  /**
   * The secret address of the calendar, made the first time it is asked for: the `secret` given is kept when none is made
   * yet, and the one already made is answered after that, so it does not change until it is rotated. Only the host or a
   * manager of the listing has one; records nothing (feature 95).
   */
  ensureLink(by: ListingCaller, secret: string): IResult<string> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (this.#calendarLink !== null) return Result.ok(this.#calendarLink);
    if (!isValidCalendarLink(secret, this.#listingId)) return Result.fail(new InvalidCalendarLink());

    this.#calendarLink = secret;
    return Result.ok(secret);
  }

  /**
   * Replaces the secret address with `secret` at once: the one it had stops being the calendar's. Only the host or a
   * manager of the listing rotates it; records that it was rotated, never the secret itself (feature 95).
   */
  rotateLink(by: ListingCaller, secret: string): IResult<string> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (!isValidCalendarLink(secret, this.#listingId)) return Result.fail(new InvalidCalendarLink());

    this.#calendarLink = secret;
    this.record(CalendarLinkRotatedEvent.set({ listingId: this.#listingId }));
    return Result.ok(secret);
  }

  /** The host of the listing, or a manager of its organisation, acts on its calendar; a viewer and anyone else do not. */
  private actsForHost(by: ListingCaller): boolean {
    return this.#hostId.equals(by.id) || by.managesOrganisation;
  }

  /** The host blocks the nights of the range. Nights already blocked stay blocked, and record nothing when none changed. */
  block(by: ListingCaller, range: NightRange, at: Date = new Date()): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());
    if (range.nights().some(night => this.holds(night, at))) return Result.fail(new NightsAlreadyBooked());

    const fresh = range.nights().filter(night => !this.#blocked.has(night));
    if (fresh.length === 0) return Result.ok();

    fresh.forEach(night => {
      this.#blocked.add(night);
      // A hold that has run out is no longer one: the night is the host's now.
      this.#booked.delete(night);
    });
    this.record(NightsBlockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /** The host frees the nights of the range. Nights not blocked stay free, and record nothing when none changed. */
  unblock(by: ListingCaller, range: NightRange): IResult<undefined> {
    if (!this.actsForHost(by)) return Result.fail(new NotTheListingHost());

    const blocked = range.nights().filter(night => this.#blocked.has(night));
    if (blocked.length === 0) return Result.ok();

    blocked.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /**
   * A booking takes the nights of its stay, all or none: a night blocked by the host or held or taken at `at` refuses the
   * whole stay. `heldUntil` is when a request's hold ends; a confirmed booking takes its nights with none. A
   * traveller's hold takes them with `heldFor`, the traveller, for whom they stay free; and a booking `for` that
   * traveller takes nights their own hold keeps. It records that they were taken.
   */
  take(
    bookingId: Id,
    nights: string[],
    {
      heldUntil = null,
      heldFor = null,
      at = new Date(),
      for: asker = null,
      nightCap = null,
    }: { heldUntil?: Date | null; heldFor?: Id | null; at?: Date; nightCap?: number | null } & Asker = {},
  ): IResult<undefined> {
    if (!this.givesEveryNight(nights, at, { for: asker })) return Result.fail(new NightsNotAvailable());
    // A confirmed booking's nights count against the city's cap; a request's do not, until it is accepted (feature 93).
    if (heldUntil === null && !this.withinNightCap(nights, nightCap)) return Result.fail(new NightCapReached());

    nights.forEach(night =>
      this.#booked.set(night, { bookingId: bookingId.value, heldUntil, heldFor: heldFor ? heldFor.value : null }),
    );

    this.record(
      NightsTakenEvent.set({
        listingId: this.#listingId,
        bookingId: bookingId.value,
        from: nights[0],
        to: nights[nights.length - 1],
      }),
    );
    return Result.ok();
  }

  /**
   * The request is accepted: its nights are kept for good. Refused when the booking holds none, or a hold of it has run
   * out at `at`: a request past its time is not kept, and nor is one whose nights would pass `nightCap` in a year. Records nothing;
   * the booking records that it was accepted.
   */
  keep(bookingId: Id, at: Date = new Date(), nightCap: number | null = null): IResult<undefined> {
    const mine = [...this.#booked].filter(([, taken]) => taken.bookingId === bookingId.value);
    const runOut = mine.some(([, taken]) => taken.heldUntil !== null && taken.heldUntil.getTime() <= at.getTime());
    if (mine.length === 0 || runOut) return Result.fail(new NightsNotHeld());
    // Accepting confirms the nights: they count against the city's cap for their years, as a confirmed booking's do (feature 93).
    if (
      !this.withinNightCap(
        mine.map(([night]) => night),
        nightCap,
      )
    )
      return Result.fail(new NightCapReached());

    mine.forEach(([night]) => this.#booked.set(night, { bookingId: bookingId.value, heldUntil: null, heldFor: null }));
    return Result.ok();
  }

  /**
   * The nights a request held are freed: it was declined, or it expired. Only a hold is released; a confirmed booking's
   * nights are never freed, unless `kept` says the booking was cancelled, the one case where a taken night is released.
   * Records that they were freed, and returns whether any night was: a release that frees nothing records nothing.
   */
  release(bookingId: Id, { kept = false }: { kept?: boolean } = {}): boolean {
    const freed = [...this.#booked]
      .filter(([, taken]) => taken.bookingId === bookingId.value && (kept || taken.heldUntil !== null))
      .map(([night]) => night)
      .sort();
    if (freed.length === 0) return false;

    freed.forEach(night => this.#booked.delete(night));
    this.record(
      NightsReleasedEvent.set({
        listingId: this.#listingId,
        bookingId: bookingId.value,
        from: freed[0],
        to: freed[freed.length - 1],
      }),
    );
    return true;
  }

  /**
   * Whether none of the given nights is blocked by the host or held or taken by a booking at `at`. A night a traveller's
   * hold keeps is free `for` that traveller, and for them only.
   */
  givesEveryNight(nights: string[], at: Date = new Date(), { for: asker = null }: Asker = {}): boolean {
    return nights.every(night => !this.#blocked.has(night) && !this.holds(night, at, asker));
  }

  /** Each of the given nights, in the order given, with whether it may be booked at `at`. */
  availability(nights: string[], at: Date = new Date()): NightAvailability[] {
    return nights.map(date => ({ date, available: !this.#blocked.has(date) && !this.holds(date, at) }));
  }

  /**
   * The nights a confirmed booking takes in a calendar year, by the dates of the bookings as they stand: a request's hold is not
   * one. Records nothing (feature 93).
   */
  confirmedNightsIn(year: string): number {
    return [...this.#booked].filter(([night, taken]) => taken.heldUntil === null && yearOf(night) === year).length;
  }

  /**
   * What the nights of the range say of occupancy: how many are not blocked by the host, which are the nights a booking
   * may take, and how many of those a confirmed booking takes. A confirmed night is one taken with no hold; a night a
   * request or a traveller's hold keeps is neither. Records nothing.
   */
  occupancy(nights: string[]): { notBlocked: number; confirmed: number } {
    const open = nights.filter(night => !this.#blocked.has(night));
    const confirmed = open.filter(night => this.#booked.get(night)?.heldUntil === null).length;
    return { notBlocked: open.length, confirmed };
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      hostId: this.#hostId.value,
      blockedNights: [...this.#blocked].sort(),
      bookedNights: [...this.#booked]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([night, taken]) => ({
          night,
          bookingId: taken.bookingId,
          heldUntil: taken.heldUntil ? taken.heldUntil.toISOString() : null,
          ...(taken.heldFor !== null ? { heldFor: taken.heldFor } : {}),
        })),
      calendarLink: this.#calendarLink,
      version: this.version,
    };
  }

  /**
   * Whether confirming the given nights keeps every calendar year they fall in within the cap: the nights confirmed in it already,
   * and these. Nothing is capped when there is no cap (null). The nights given are not yet confirmed, so none is counted twice.
   */
  private withinNightCap(nights: string[], nightCap: number | null): boolean {
    if (nightCap === null) return true;
    const years = [...new Set(nights.map(yearOf))];
    return years.every(
      year => this.confirmedNightsIn(year) + nights.filter(night => yearOf(night) === year).length <= nightCap,
    );
  }

  /**
   * Whether a night is taken at `at`: a confirmed booking's night always is; a request's or a traveller's hold's only
   * while it runs, and a traveller's hold never for the traveller it keeps the night for.
   */
  private holds(night: string, at: Date, asker: Id | null = null): boolean {
    const taken = this.#booked.get(night);
    if (taken === undefined) return false;
    if (taken.heldFor !== null && asker !== null && taken.heldFor === asker.value) return false;
    return taken.heldUntil === null || taken.heldUntil.getTime() > at.getTime();
  }
}
