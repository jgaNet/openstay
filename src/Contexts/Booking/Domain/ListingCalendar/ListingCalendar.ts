import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { CalendarSnapshot } from '@Contexts/Booking/Domain/ListingCalendar/DTOs';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import {
  NightsBlockedEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/ListingCalendar/Events/CalendarEvents';

/**
 * The calendar of one listing: which of its nights its host has blocked. A night is blocked or free. Nights that
 * requests and bookings take join this aggregate later, so the rule against a night booked twice is one rule
 * (docs/adr/0004-the-calendar-and-the-stay-limits.md). Blocking a blocked night, or freeing a free one, changes
 * nothing and records nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #blocked: Set<string>;

  private constructor({
    id,
    version,
    listingId,
    blocked,
  }: {
    id: Id;
    version: number;
    listingId: string;
    blocked: string[];
  }) {
    super(id, version);
    this.#listingId = listingId;
    this.#blocked = new Set(blocked);
  }

  /**
   * A calendar for a listing that has none yet, with no night blocked; its Id is generated here. Its creation is no
   * fact of the business, so nothing is recorded: the nights blocked and freed are the facts.
   */
  static create({ listingId }: { listingId: string }): ListingCalendar {
    return new ListingCalendar({ id: Id.generate(), version: 0, listingId, blocked: [] });
  }

  /** Rebuilds a calendar from storage. Records nothing. */
  static fromSnapshot(snapshot: CalendarSnapshot): ListingCalendar {
    return new ListingCalendar({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      blocked: snapshot.blockedNights,
    });
  }

  toSnapshot(): CalendarSnapshot {
    return {
      id: this.id.value,
      listingId: this.#listingId,
      blockedNights: [...this.#blocked].sort(),
      version: this.version,
    };
  }

  /** Blocks the nights of the range that are free; the ones already blocked stay as they are. */
  blockNights(range: NightRange): IResult {
    const nights = range.nights.filter(night => !this.#blocked.has(night));
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.#listingId, nights }));
    return Result.ok();
  }

  /** Frees the nights of the range that are blocked; the ones already free stay as they are. */
  unblockNights(range: NightRange): IResult {
    const nights = range.nights.filter(night => this.#blocked.has(night));
    if (nights.length === 0) return Result.ok();

    nights.forEach(night => this.#blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.#listingId, nights }));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get listingId(): string {
    return this.#listingId;
  }
}
