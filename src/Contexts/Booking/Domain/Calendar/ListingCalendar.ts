import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { NightsTaken, NotTheHostOfListing } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';

/** A night a booking took, and the booking that holds it. */
export interface TakenNight {
  night: string;
  bookingId: string;
}

/** What the database holds of a calendar, as it was last written. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blockedNights: string[];
  takenNights: TakenNight[];
  version: number;
}

/**
 * The nights of one listing that cannot be booked: the nights its host blocked, and the nights a booking took. A night
 * is free unless it is one of those; a request for a stay is given only if every night of it is free, and the nights it
 * takes are recorded here with the booking that holds them, so no night is ever held twice (ADR 7).
 *
 * Only the host of the listing blocks and frees nights, and the host cannot block a night a booking holds. Blocking a
 * night already blocked, or freeing one that is not, is accepted and changes nothing, and records nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly listingId: string;
  #blocked: Set<string>;
  #taken: Map<string, string>;

  private constructor(id: Id, listingId: string, blocked: Set<string>, taken: Map<string, string>, version: number) {
    super(id, version);
    this.listingId = listingId;
    this.#blocked = blocked;
    this.#taken = taken;
  }

  /** The calendar of a listing that has none yet: every night free, and a new identity. */
  static create({ listingId }: { listingId: string }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), new Map(), 0);
  }

  /** Rebuilds a calendar from storage: records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Set(snapshot.blockedNights),
      new Map(snapshot.takenNights.map(({ night, bookingId }) => [night, bookingId])),
      snapshot.version,
    );
  }

  /** The blocked nights, in date order. */
  get blockedNights(): string[] {
    return [...this.#blocked].sort();
  }

  /** The nights booking took, in date order, each with the booking that holds it. */
  get takenNights(): TakenNight[] {
    return [...this.#taken]
      .map(([night, bookingId]) => ({ night, bookingId }))
      .sort((a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0));
  }

  /** Blocks each night of the range; records NightsBlocked only if at least one of them was free before. */
  block({ actorId, hostId, range }: { actorId: string; hostId: string; range: NightRange }): IResult<unknown> {
    if (actorId !== hostId) return Result.fail(new NotTheHostOfListing());

    const nights = range.nights();
    if (nights.some(night => this.#taken.has(night))) return Result.fail(new NightsTaken());
    if (nights.every(night => this.#blocked.has(night))) return Result.ok();

    nights.forEach(night => this.#blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.listingId, ...range.details }));
    return Result.ok();
  }

  /** Frees each night of the range; records NightsUnblocked only if at least one of them was blocked before. */
  unblock({ actorId, hostId, range }: { actorId: string; hostId: string; range: NightRange }): IResult<unknown> {
    if (actorId !== hostId) return Result.fail(new NotTheHostOfListing());

    const nights = range.nights();
    if (!nights.some(night => this.#blocked.has(night))) return Result.ok();

    nights.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.listingId, ...range.details }));
    return Result.ok();
  }

  /**
   * Takes each night of the range for a booking. Refused, and nothing taken, when one of the nights is blocked or already
   * held by another booking: the first booking to take a night holds it, and a second one is refused as NightsTaken.
   * Records NightsTaken with the booking that holds them.
   */
  take({ bookingId, range }: { bookingId: string; range: NightRange }): IResult<unknown> {
    const nights = range.nights();
    if (nights.some(night => this.#blocked.has(night) || this.#taken.has(night))) {
      return Result.fail(new NightsTaken());
    }

    nights.forEach(night => this.#taken.set(night, bookingId));
    this.record(NightsTakenEvent.set({ listingId: this.listingId, ...range.details, bookingId }));
    return Result.ok();
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      blockedNights: this.blockedNights,
      takenNights: this.takenNights,
      version: this.version,
    };
  }
}
