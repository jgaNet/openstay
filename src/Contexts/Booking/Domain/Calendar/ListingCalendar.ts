import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { NotTheHostOfListing } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { NightsBlockedEvent, NightsUnblockedEvent } from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';

/** What the database holds of a calendar, as it was last written. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blockedNights: string[];
  version: number;
}

/**
 * The nights of one listing that its host has blocked: nobody can book a blocked night. A night is free unless it is
 * blocked; requests and bookings will take the others. Only the host of the listing blocks and frees nights. Blocking a
 * night already blocked, or freeing one that is not, is accepted and changes nothing, and records nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly listingId: string;
  #blocked: Set<string>;

  private constructor(id: Id, listingId: string, blocked: Set<string>, version: number) {
    super(id, version);
    this.listingId = listingId;
    this.#blocked = blocked;
  }

  /** The calendar of a listing that has none yet: every night free, and a new identity. */
  static create({ listingId }: { listingId: string }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), 0);
  }

  /** Rebuilds a calendar from storage: records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Set(snapshot.blockedNights),
      snapshot.version,
    );
  }

  /** The blocked nights, in date order. */
  get blockedNights(): string[] {
    return [...this.#blocked].sort();
  }

  /** Blocks each night of the range; records NightsBlocked only if at least one of them was free before. */
  block({ actorId, hostId, range }: { actorId: string; hostId: string; range: NightRange }): IResult<unknown> {
    if (actorId !== hostId) return Result.fail(new NotTheHostOfListing());

    const nights = range.nights();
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

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      blockedNights: this.blockedNights,
      version: this.version,
    };
  }
}
