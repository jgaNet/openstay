import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightAvailability } from './CalendarReadModels';
import { NotTheListingHost } from './CalendarExceptions';
import { NightsBlockedEvent, NightsUnblockedEvent } from './CalendarEvents';
import { NightRange } from './NightRange';

export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  hostId: string;
  /** The blocked nights, each YYYY-MM-DD. */
  blockedNights: string[];
  /** As stored: a version is never trusted to be the next one. */
  version: number;
}

/**
 * The nights of one listing that its host has blocked: a night blocked is one no traveller may book. The host of
 * the listing is the only one who blocks or frees a night; it is the host the listing had when the calendar was
 * made, which a listing keeps for good. Blocking a blocked night, or freeing a free one, changes nothing.
 */
export class ListingCalendar extends AggregateRoot {
  readonly #listingId: string;
  readonly #hostId: Id;
  readonly #blocked: Set<string>;

  private constructor(id: Id, listingId: string, hostId: Id, blocked: Set<string>, version: number) {
    super(id, version);
    this.#listingId = listingId;
    this.#hostId = hostId;
    this.#blocked = blocked;
  }

  /** A calendar of a listing with no night blocked yet. It records nothing: no night has changed. */
  static create({ listingId, hostId }: { listingId: string; hostId: Id }): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, hostId, new Set(), 0);
  }

  /** Rebuilds a calendar from storage. It records nothing. */
  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.hostId),
      new Set(snapshot.blockedNights),
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  /** The host blocks the nights of the range. Nights already blocked stay blocked, and record nothing when none changed. */
  block(by: Id, range: NightRange): IResult<undefined> {
    if (!this.#hostId.equals(by)) return Result.fail(new NotTheListingHost());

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

  /** Whether none of the given nights is blocked. */
  givesEveryNight(nights: string[]): boolean {
    return nights.every(night => !this.#blocked.has(night));
  }

  /** Each of the given nights, in the order given, with whether it may be booked. */
  availability(nights: string[]): NightAvailability[] {
    return nights.map(date => ({ date, available: !this.#blocked.has(date) }));
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      hostId: this.#hostId.value,
      blockedNights: [...this.#blocked].sort(),
      version: this.version,
    };
  }
}
