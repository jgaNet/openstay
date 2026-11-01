import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NotTheListingHost } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { NightsBlockedEvent, NightsUnblockedEvent } from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { day } from '@Contexts/Booking/Domain/Calendar/Nights';

/** What the repository stores of a calendar, and rebuilds it from. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blocked: string[];
  version: number;
}

/**
 * The nights of one listing that cannot be given (storm hot spot): today, the ones its host blocked;
 * the nights requests and bookings take will live here too, so that a night is never given twice by one
 * rule. Only the listing's host — whom Booking reads from the listing's terms — blocks and frees.
 * Blocking a night already blocked and freeing one that is not are accepted and change nothing.
 */
export class ListingCalendar extends AggregateRoot {
  private constructor(
    id: Id,
    readonly listingId: string,
    private readonly _blocked: Set<string>,
    version: number,
  ) {
    super(id, version);
  }

  /** A listing's calendar before its host first touches it: every night free. Opening it is no fact. */
  static open(listingId: string): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), 0);
  }

  get blocked(): string[] {
    return [...this._blocked].sort();
  }

  block({ from, to }: { from: unknown; to: unknown }, by: Id, host: Id): IResult<void> {
    const range = this.rangeFor(from, to, by, host);
    if (range.isFailure()) return range;

    const nights = range.data.nights.filter(night => !this._blocked.has(night));
    if (nights.length === 0) return Result.ok();
    nights.forEach(night => this._blocked.add(night));
    this.record(NightsBlockedEvent.set({ listingId: this.listingId, ...range.data.value, nights }));
    return Result.ok();
  }

  unblock({ from, to }: { from: unknown; to: unknown }, by: Id, host: Id): IResult<void> {
    const range = this.rangeFor(from, to, by, host);
    if (range.isFailure()) return range;

    const nights = range.data.nights.filter(night => this._blocked.has(night));
    if (nights.length === 0) return Result.ok();
    nights.forEach(night => this._blocked.delete(night));
    this.record(NightsUnblockedEvent.set({ listingId: this.listingId, ...range.data.value, nights }));
    return Result.ok();
  }

  private rangeFor(from: unknown, to: unknown, by: Id, host: Id): IResult<NightRange> {
    if (!by.equals(host)) return Result.fail(new NotTheListingHost(this.listingId));
    return NightRange.create(from, to);
  }

  static fromSnapshot(snapshot: ListingCalendarSnapshot): ListingCalendar {
    const valid = snapshot.blocked.every(night => day(night) !== null);
    if (!snapshot.id || !snapshot.listingId || !valid) throw new Error(`Corrupted calendar snapshot ${snapshot.id}`);
    return new ListingCalendar(new Id(snapshot.id), snapshot.listingId, new Set(snapshot.blocked), snapshot.version);
  }

  toSnapshot(): ListingCalendarSnapshot {
    return { id: this._id.value, listingId: this.listingId, blocked: this.blocked, version: this.version };
  }
}
