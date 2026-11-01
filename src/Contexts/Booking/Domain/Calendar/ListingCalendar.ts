import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightsBooked, NotTheListingHost } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import {
  NightsBlockedEvent,
  NightsTakenEvent,
  NightsUnblockedEvent,
} from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { day } from '@Contexts/Booking/Domain/Calendar/Nights';
import { NightsNotAvailable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/** A night a booking took, and which booking took it. */
export interface BookedNight {
  night: string;
  bookingId: string;
}

/** What the repository stores of a calendar, and rebuilds it from. */
export interface ListingCalendarSnapshot {
  id: string;
  listingId: string;
  blocked: string[];
  booked: BookedNight[];
  version: number;
}

/**
 * The nights of one listing that cannot be given (storm hot spot): the ones its host blocked and the
 * ones bookings took, so that a night is never given twice by one rule; it holds only which booking
 * took which night, never the bookings (storm book-instantly). Only the listing's host — whom Booking
 * reads from the listing's terms — blocks and frees, never a booked night. Blocking a night already
 * blocked and freeing one that is not are accepted and change nothing.
 */
export class ListingCalendar extends AggregateRoot {
  private constructor(
    id: Id,
    readonly listingId: string,
    private readonly _blocked: Set<string>,
    private readonly _booked: Map<string, string>,
    version: number,
  ) {
    super(id, version);
  }

  /** A listing's calendar before its host first touches it: every night free. Opening it is no fact. */
  static open(listingId: string): ListingCalendar {
    return new ListingCalendar(Id.generate(), listingId, new Set(), new Map(), 0);
  }

  get blocked(): string[] {
    return [...this._blocked].sort();
  }

  get booked(): BookedNight[] {
    return [...this._booked.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([night, bookingId]) => ({ night, bookingId }));
  }

  /**
   * The booking takes these nights, every one or none: refused when one of them is blocked or taken
   * already — the second of two travellers, re-decided from a fresh read after losing the race.
   */
  take(nights: string[], bookingId: string): IResult<void> {
    const unavailable = nights.filter(night => this._blocked.has(night) || this._booked.has(night));
    if (unavailable.length > 0) return Result.fail(new NightsNotAvailable(this.listingId, unavailable));
    nights.forEach(night => this._booked.set(night, bookingId));
    this.record(NightsTakenEvent.set({ listingId: this.listingId, bookingId, nights: [...nights] }));
    return Result.ok();
  }

  block({ from, to }: { from: unknown; to: unknown }, by: Id, host: Id): IResult<void> {
    const range = this.rangeFor(from, to, by, host);
    if (range.isFailure()) return range;

    const booked = range.data.nights.filter(night => this._booked.has(night));
    if (booked.length > 0) return Result.fail(new NightsBooked(this.listingId, booked));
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
    const booked = snapshot.booked ?? [];
    const valid =
      snapshot.blocked.every(night => day(night) !== null) &&
      booked.every(({ night, bookingId }) => day(night) !== null && !!bookingId);
    if (!snapshot.id || !snapshot.listingId || !valid) throw new Error(`Corrupted calendar snapshot ${snapshot.id}`);
    return new ListingCalendar(
      new Id(snapshot.id),
      snapshot.listingId,
      new Set(snapshot.blocked),
      new Map(booked.map(({ night, bookingId }) => [night, bookingId])),
      snapshot.version,
    );
  }

  toSnapshot(): ListingCalendarSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      blocked: this.blocked,
      booked: this.booked,
      version: this.version,
    };
  }
}
