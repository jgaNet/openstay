import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightAvailability } from './CalendarReadModels';
import { NightsAlreadyBooked, NightsNotAvailable, NotTheListingHost } from './CalendarExceptions';
import { NightsBlockedEvent, NightsTakenEvent, NightsUnblockedEvent } from './CalendarEvents';
import { NightRange } from './NightRange';

export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  hostId: string;
  /** The blocked nights, each YYYY-MM-DD. */
  blockedNights: string[];
  /** The nights taken by a booking, each with the booking that took it. Never freed. */
  bookedNights: { night: string; bookingId: string }[];
  /** As stored: a version is never trusted to be the next one. */
  version: number;
}

/**
 * The nights of one listing that its host has blocked: a night blocked is one no traveller may book. The host of
 * the listing is the only one who blocks or frees a night; it is the host the listing had when the calendar was
 * made, which a listing keeps for good. Blocking a blocked night, or freeing a free one, changes nothing.
 * A booking takes the nights of its stay; a night taken is no longer free to book, quote, search or block.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #hostId: Id;
  readonly #blocked: Set<string>;
  readonly #booked: Map<string, string>;

  private constructor(
    id: Id,
    listingId: string,
    hostId: Id,
    blocked: Set<string>,
    booked: Map<string, string>,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#hostId = hostId;
    this.#blocked = blocked;
    this.#booked = booked;
  }

  /** A calendar of a listing with no night blocked yet. It records nothing: no night has changed. */
  static create({ listingId, hostId }: { listingId: string; hostId: Id }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, hostId, new Set(), new Map(), 0);
  }

  /** Rebuilds a calendar from storage. It records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.hostId),
      new Set(snapshot.blockedNights),
      new Map(snapshot.bookedNights.map(each => [each.night, each.bookingId])),
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  /** The host blocks the nights of the range. Nights already blocked stay blocked, and record nothing when none changed. */
  block(by: Id, range: NightRange): IResult<undefined> {
    if (!this.#hostId.equals(by)) return Result.fail(new NotTheListingHost());
    if (range.nights().some(night => this.#booked.has(night))) return Result.fail(new NightsAlreadyBooked());

    const fresh = range.nights().filter(night => !this.#blocked.has(night));
    if (fresh.length === 0) return Result.ok();

    fresh.forEach(night => this.#blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /** The host frees the nights of the range. Nights not blocked stay free, and record nothing when none changed. */
  unblock(by: Id, range: NightRange): IResult<undefined> {
    if (!this.#hostId.equals(by)) return Result.fail(new NotTheListingHost());

    const blocked = range.nights().filter(night => this.#blocked.has(night));
    if (blocked.length === 0) return Result.ok();

    blocked.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.#listingId, ...range.value }));
    return Result.ok();
  }

  /**
   * A booking takes the nights of its stay, all or none: a night blocked by the host or already taken refuses the whole
   * stay. The nights taken stay taken for good. It records that they were taken.
   */
  take(bookingId: Id, nights: string[]): IResult<undefined> {
    if (!this.givesEveryNight(nights)) return Result.fail(new NightsNotAvailable());

    nights.forEach(night => this.#booked.set(night, bookingId.value));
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

  /** Whether none of the given nights is blocked by the host or taken by a booking. */
  givesEveryNight(nights: string[]): boolean {
    return nights.every(night => !this.#blocked.has(night) && !this.#booked.has(night));
  }

  /** Each of the given nights, in the order given, with whether it may be booked. */
  availability(nights: string[]): NightAvailability[] {
    return nights.map(date => ({ date, available: !this.#blocked.has(date) && !this.#booked.has(date) }));
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      hostId: this.#hostId.value,
      blockedNights: [...this.#blocked].sort(),
      bookedNights: [...this.#booked].sort().map(([night, bookingId]) => ({ night, bookingId })),
      version: this.version,
    };
  }
}
